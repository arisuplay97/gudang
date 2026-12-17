import React, { useState, useEffect, useRef, useMemo } from "react";
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth-context";
import { apiFetch } from "@/lib/api";
import { initialFilters, useAnalytics } from "@/components/dashboard/data";
import { rangeFor, todayWita, type AtkReport } from "@/lib/atk-report";
import { asksAtk, canReadAtk, tiaraSummary, type ActionLink, type TiaraMap } from "@/lib/tiara-summary";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sparkles,
  Bot,
  Send,
  Settings2,
  Trash2,
  Copy,
  Check,
  RotateCcw,
  MapPin,
  Package,
  ArrowRight,
  ShieldCheck,
  AlertTriangle,
  Database,
  Cpu,
  Eye,
  EyeOff,
  ExternalLink,
  MessageSquare,
  ChevronRight,
  Layers,
  Sparkle,
  CornerDownLeft,
  ArrowUp,
  ChevronDown,
  Plus,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";

/* ── Type Definitions ── */
export type AiProvider = "gemini" | "openai" | "claude" | "deepseek" | "ollama" | "custom";

export interface AiConfig {
  provider: AiProvider;
  customProviderName?: string;
  apiKey: string;
  model: string;
  customBaseUrl?: string;
  temperature: number;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  timestamp: string;
  actionLinks?: ActionLink[];
  isLocalEngine?: boolean;
}

export interface ChatSession {
  id: string;
  title: string;
  updatedAt: string;
  messages: ChatMessage[];
}

const DEFAULT_CONFIG: AiConfig = {
  provider: "gemini",
  apiKey: "",
  model: "gemini-1.5-pro",
  temperature: 0.3,
};

const PROVIDER_MODELS: Record<AiProvider, { label: string; models: string[] }> = {
  gemini: {
    label: "Google Gemini",
    models: ["gemini-1.5-pro", "gemini-1.5-flash", "gemini-2.0-flash"],
  },
  openai: {
    label: "OpenAI",
    models: ["gpt-4o", "gpt-4o-mini", "o3-mini", "gpt-4-turbo"],
  },
  claude: {
    label: "Anthropic Claude",
    models: ["claude-3-7-sonnet-20250219", "claude-3-5-sonnet-20241022", "claude-3-5-haiku-20241022"],
  },
  deepseek: {
    label: "DeepSeek",
    models: ["deepseek-chat", "deepseek-reasoner"],
  },
  ollama: {
    label: "Local LLM / Ollama",
    models: ["llama3.2", "qwen2.5-coder", "mistral", "deepseek-r1:8b"],
  },
  custom: {
    label: "Custom / Mandiri (OpenAI-Compatible REST)",
    models: ["custom-model", "llama-3.3-70b", "mixtral-8x7b", "qwen-2.5-72b"],
  },
};

/**
 * Normalizes user-provided base URL to standard /chat/completions endpoint
 */
export function resolveChatEndpoint(baseUrl?: string, provider?: AiProvider): string {
  if (provider === "gemini") return "";
  if (provider === "claude" && !baseUrl?.trim()) return "https://api.anthropic.com/v1/messages";
  if (provider === "deepseek" && !baseUrl?.trim()) return "https://api.deepseek.com/v1/chat/completions";
  if (provider === "ollama" && !baseUrl?.trim()) return "http://localhost:11434/v1/chat/completions";

  let clean = (baseUrl || "").trim().replace(/\/+$/, "");
  if (!clean) {
    return "https://api.openai.com/v1/chat/completions";
  }
  if (clean.endsWith("/chat/completions")) {
    return clean;
  }
  if (clean.endsWith("/v1") || clean.endsWith("/v1beta")) {
    return `${clean}/chat/completions`;
  }
  return `${clean}/v1/chat/completions`;
}

/**
 * Helper to render clean markdown formatting without excessive raw asterisks
 */
export function renderFormattedText(text: string) {
  if (!text) return "";
  // Split by markdown bold (**...**) and italic (*...*)
  const parts = text.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length >= 4) {
      return (
        <strong key={i} className="font-semibold text-foreground">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("*") && part.endsWith("*") && part.length >= 2) {
      return <em key={i}>{part.slice(1, -1)}</em>;
    }
    return part;
  });
}

/** Logo kecil Tiara: dipakai sebagai avatar asisten. */
function TiaraMark({ className = "" }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`grid place-items-center rounded-full bg-gradient-to-br from-sky-500 via-blue-600 to-indigo-600 text-white shadow-[0_6px_14px_-6px_rgb(37_99_235/0.7)] ${className}`}
    >
      <Sparkles className="h-[52%] w-[52%]" strokeWidth={2} />
    </span>
  );
}

type MdBlock =
  | { type: "heading"; text: string }
  | { type: "ul" | "ol" | "p"; lines: string[] }
  | { type: "quote"; text: string }
  | { type: "table"; header: string[]; rows: string[][] };

const MD_BULLET = /^\s*[-*•]\s+/;
const MD_NUMBERED = /^\s*\d+[.)]\s+/;
const MD_HEADING = /^\s*#{1,4}\s+/;
const MD_QUOTE = /^\s*>\s?/;
const mdCells = (line: string) => line.split("|").map((c) => c.trim()).filter(Boolean);

/** Memecah teks jawaban menjadi blok markdown ringan (judul, daftar, tabel, kutipan, paragraf). */
function parseMarkdownBlocks(content: string): MdBlock[] {
  const lines = content.replace(/\r/g, "").split("\n");
  const blocks: MdBlock[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    if (line.includes("|") && /^\s*\|?\s*:?-{3,}/.test(lines[i + 1] || "")) {
      const header = mdCells(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].includes("|")) rows.push(mdCells(lines[i++]));
      blocks.push({ type: "table", header, rows });
      continue;
    }
    if (MD_HEADING.test(line)) {
      blocks.push({ type: "heading", text: line.replace(MD_HEADING, "") });
      i++;
      continue;
    }
    if (MD_QUOTE.test(line)) {
      const parts: string[] = [];
      while (i < lines.length && MD_QUOTE.test(lines[i])) parts.push(lines[i++].replace(MD_QUOTE, ""));
      blocks.push({ type: "quote", text: parts.join(" ") });
      continue;
    }
    const matcher = MD_BULLET.test(line) ? MD_BULLET : MD_NUMBERED.test(line) ? MD_NUMBERED : null;
    if (matcher) {
      const items: string[] = [];
      while (i < lines.length && matcher.test(lines[i])) items.push(lines[i++].replace(matcher, ""));
      blocks.push({ type: matcher === MD_BULLET ? "ul" : "ol", lines: items });
      continue;
    }
    const para: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !MD_HEADING.test(lines[i]) &&
      !MD_QUOTE.test(lines[i]) &&
      !MD_BULLET.test(lines[i]) &&
      !MD_NUMBERED.test(lines[i])
    ) {
      para.push(lines[i++]);
    }
    blocks.push({ type: "p", lines: para });
  }
  return blocks;
}

/** Render jawaban asisten sebagai node React (tanpa innerHTML, aman dari XSS). */
function MessageContent({ content }: { content: string }) {
  const blocks = useMemo(() => parseMarkdownBlocks(content), [content]);
  return (
    <div className="space-y-3 break-words text-[15px] leading-7 text-foreground">
      {blocks.map((block, idx) => {
        switch (block.type) {
          case "heading":
            return (
              <h3 key={idx} className="pt-1 text-[16.5px] font-semibold leading-snug tracking-[-0.01em]">
                {renderFormattedText(block.text)}
              </h3>
            );
          case "quote":
            return (
              <blockquote key={idx} className="rounded-r-lg border-l-[3px] border-primary/40 bg-primary/[0.04] py-1.5 pl-3.5 pr-3 text-[14.5px] text-muted-foreground">
                {renderFormattedText(block.text)}
              </blockquote>
            );
          case "ul":
            return (
              <ul key={idx} className="list-disc space-y-1.5 pl-5 marker:text-muted-foreground/60">
                {block.lines.map((l, i) => (
                  <li key={i} className="pl-1">{renderFormattedText(l)}</li>
                ))}
              </ul>
            );
          case "ol":
            return (
              <ol key={idx} className="list-decimal space-y-1.5 pl-5 marker:font-medium marker:text-muted-foreground">
                {block.lines.map((l, i) => (
                  <li key={i} className="pl-1">{renderFormattedText(l)}</li>
                ))}
              </ol>
            );
          case "table":
            return (
              <div key={idx} className="overflow-x-auto rounded-xl bg-muted/50">
                <table className="w-full text-left text-[13px] leading-5">
                  <thead>
                    <tr className="text-[11.5px] uppercase tracking-[0.05em] text-muted-foreground">
                      {block.header.map((h, i) => (
                        <th key={i} className="whitespace-nowrap px-3.5 py-2.5 font-semibold">{renderFormattedText(h)}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, r) => (
                      <tr key={r} className="border-t border-border/70">
                        {row.map((col, c) => (
                          <td key={c} className="px-3.5 py-2.5 align-top">{renderFormattedText(col)}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          default:
            return (
              <p key={idx} className="whitespace-pre-line">
                {renderFormattedText(block.lines.join("\n"))}
              </p>
            );
        }
      })}
    </div>
  );
}

const STARTER_PROMPTS = [
  {
    category: "Audit Lapangan",
    title: "Kesesuaian Pemasangan Fisik",
    prompt:
      "Audit kesesuaian material yang telah terdistribusi ke cabang terhadap titik pemasangan fisik dan bukti foto di lapangan. Tampilkan deviasi atau anomali yang ditemukan.",
    icon: ShieldCheck,
  },
  {
    category: "Audit Geospasial",
    title: "Analisis Deviasi Lapangan GIS",
    prompt:
      "Berapa banyak aksesoris perpipaan yang terpasang dengan deviasi lokasi signifikan dari SPK awal? Tampilkan cabang dan rekomendasi tindak lanjutnya.",
    icon: MapPin,
  },
  {
    category: "Pengawasan Distribusi",
    title: "Rekap Surat Jalan (BPB) & Batas Waktu",
    prompt:
      "Tampilkan ringkasan distribusi material ke cabang-cabang Lombok Tengah, ketepatan waktu pemasangan, serta status verifikasi penerimaannya.",
    icon: Layers,
  },
  {
    category: "Laporan Eksekutif",
    title: "Ringkasan Audit & Pengawasan",
    prompt:
      "Buatkan draf ringkasan eksekutif audit ketertelusuran material, ketepatan waktu pemasangan, dan pengawasan fisik lapangan untuk Direktur PERUMDAM Tirta Ardhia Rinjani.",
    icon: AlertTriangle,
  },
];

export default function AiAssistantPage() {
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const { user } = useAuth();
  const isAdmin = (user?.role || "").toUpperCase() === "ADMIN";
  const storageScope = `${user?.id}:${user?.role}:${user?.branchId ?? "-"}`;
  const sessionsKey = `sigaplek_ai_sessions:${storageScope}`;
  const configKey = `sigaplek_ai_config:${storageScope}`;

  /* ── State ── */
  const [config, setConfig] = useState<AiConfig>(() => {
    try {
      const saved = localStorage.getItem(configKey);
      return saved ? JSON.parse(saved) : DEFAULT_CONFIG;
    } catch {
      return DEFAULT_CONFIG;
    }
  });

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [tempApiKey, setTempApiKey] = useState(config.apiKey);
  const [showApiKey, setShowApiKey] = useState(false);
  const [isSavingConfig, setIsSavingConfig] = useState(false);
  const [inputQuery, setInputQuery] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Synchronize server AI config on mount
  useEffect(() => {
    let active = true;
    apiFetch<{ config: (AiConfig & { hasApiKey?: boolean }) | null }>("/api/ai/config")
      .then((res) => {
        if (!active || !res?.config) return;
        const serverConfig = res.config;
        setConfig((prev) => {
          const merged: AiConfig = {
            ...prev,
            provider: serverConfig.provider || prev.provider,
            model: serverConfig.model || prev.model,
            apiKey: serverConfig.apiKey || prev.apiKey,
            customBaseUrl: serverConfig.customBaseUrl ?? prev.customBaseUrl,
            customProviderName: serverConfig.customProviderName ?? prev.customProviderName,
            temperature: typeof serverConfig.temperature === "number" ? serverConfig.temperature : prev.temperature,
          };
          localStorage.setItem(configKey, JSON.stringify({ ...merged, apiKey: serverConfig.apiKey || "" }));
          return merged;
        });
        if (serverConfig.apiKey) {
          setTempApiKey(serverConfig.apiKey);
        }
      })
      .catch((e) => {
        console.warn("Konfigurasi server AI belum tersinkron:", e);
      });
    return () => {
      active = false;
    };
  }, [configKey]);

  // Chat sessions state
  const [sessions, setSessions] = useState<ChatSession[]>(() => {
    try {
      const saved = localStorage.getItem(sessionsKey);
      if (saved) return JSON.parse(saved);
    } catch {
      // fallback
    }
    return [
      {
        id: "default-1",
        title: "Audit & Pengawasan Lapangan",
        updatedAt: new Date().toISOString(),
        messages: [],
      },
    ];
  });

  const [activeSessionId, setActiveSessionId] = useState<string>(() => {
    return sessions[0]?.id || "default-1";
  });

  const activeSession = useMemo(() => {
    return (
      sessions.find((s) => s.id === activeSessionId) ||
      sessions[0] || {
        id: "default-1",
        title: "Audit & Pengawasan Lapangan",
        updatedAt: new Date().toISOString(),
        messages: [],
      }
    );
  }, [sessions, activeSessionId]);

  // Persist sessions
  useEffect(() => {
    try {
      localStorage.setItem(sessionsKey, JSON.stringify(sessions));
    } catch (e) {
      console.error(e);
    }
  }, [sessions, sessionsKey]);

  // Save config (Local + Central Server Database)
  const handleSaveConfig = async () => {
    const newConfig = { ...config, apiKey: tempApiKey.trim() };

    if (isAdmin) {
      setIsSavingConfig(true);
      try {
        const saved = await apiFetch<{ config?: { apiKey?: string } }>("/api/ai/config", {
          method: "POST",
          body: JSON.stringify(newConfig),
        });
        // Kunci asli hanya disimpan terenkripsi di server; peramban cukup menyimpan versi tersamar.
        const safeConfig = { ...newConfig, apiKey: saved?.config?.apiKey ?? "" };
        setConfig(safeConfig);
        setTempApiKey(safeConfig.apiKey);
        localStorage.setItem(configKey, JSON.stringify(safeConfig));
        toast({
          title: "Konfigurasi AI Disimpan",
          description: `Konfigurasi model ${newConfig.model} berhasil disimpan ke database.`,
        });
        setSettingsOpen(false);
      } catch (err: any) {
        toast({
          title: "Gagal menyimpan konfigurasi",
          description: err?.message || "Server tidak dapat menyimpan konfigurasi AI.",
          variant: "destructive",
        });
      } finally {
        setIsSavingConfig(false);
      }
    } else {
      setConfig(newConfig);
      localStorage.setItem(configKey, JSON.stringify({ ...newConfig, apiKey: "" }));
      setSettingsOpen(false);
      toast({
        title: "Konfigurasi AI Disimpan Lokal",
        description: `Model: ${newConfig.model} (${PROVIDER_MODELS[newConfig.provider]?.label})`,
      });
    }
  };

  /* ── Live Database Feeds ── */
  const { data: analytics } = useAnalytics(initialFilters);
  const gisView = user?.role === "CABANG" || isAdmin ? "branch" : "map";
  const { data: gisData } = useQuery({
    queryKey: ["ai-context-gis", user?.id, user?.branchId, gisView],
    queryFn: () => apiFetch<TiaraMap>(`/api/gis/material-locations?view=${gisView}`),
    enabled: !!user && user.role !== "GUDANG",
    refetchInterval: 60_000,
  });

  // Composer: tinggi mengikuti isi
  const composerRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [inputQuery]);

  const greeting = useMemo(() => {
    const hour = new Date().getHours();
    if (hour < 11) return "Selamat pagi";
    if (hour < 15) return "Selamat siang";
    if (hour < 18) return "Selamat sore";
    return "Selamat malam";
  }, []);

  // Auto scroll
  const messagesEndRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [activeSession?.messages, isGenerating]);

  /* ── Session Handlers ── */
  const handleNewSession = () => {
    const newSess: ChatSession = {
      id: "sess-" + Date.now(),
      title: `Analisis #${sessions.length + 1}`,
      updatedAt: new Date().toISOString(),
      messages: [],
    };
    setSessions([newSess, ...sessions]);
    setActiveSessionId(newSess.id);
  };

  const handleClearCurrentSession = () => {
    setSessions((prev) =>
      prev.map((s) =>
        s.id === activeSessionId
          ? { ...s, messages: [], updatedAt: new Date().toISOString() }
          : s
      )
    );
    toast({ title: "Percakapan dibersihkan" });
  };

  const handleDeleteSession = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (sessions.length <= 1) {
      handleClearCurrentSession();
      return;
    }
    const filtered = sessions.filter((s) => s.id !== id);
    setSessions(filtered);
    if (activeSessionId === id) {
      setActiveSessionId(filtered[0]?.id || "default-1");
    }
  };

  const handleCopyText = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
    toast({ title: "Teks disalin ke clipboard" });
  };

  /* ── Smart Response Engine (Real AI or Local Contextual Fallback) ── */
  const generateResponse = async (userPrompt: string) => {
    if (!user) throw new Error("Silakan masuk kembali.");
    const range = rangeFor("month", todayWita());
    const atk = asksAtk(userPrompt) && canReadAtk(user.role)
      ? await apiFetch<AtkReport>(`/api/atk/recap?${new URLSearchParams({ ...range })}`).catch(() => undefined)
      : undefined;
    const { context: auditContext, content, actionLinks } = tiaraSummary(userPrompt, user.role, {
      analytics, gis: gisData, atk, month: range.from.slice(0, 7),
    });
    const instructions = `Anda adalah TIARA, asisten PERUMDAM Tirta Ardhia Rinjani. Bantu pengguna memahami modul yang dapat diaksesnya. Jawab dalam bahasa Indonesia berdasarkan data yang tersedia. Jika data tidak tersedia, katakan demikian. Anda hanya dapat membaca, tidak dapat mengubah data. Bedakan stok fisik, cadangan retur dan stok siap pasang. Jangan menjumlahkan satuan ATK yang berbeda.`;

    // 1. Prioritaskan eksekusi AI melalui Server Backend (Menggunakan API Key terpusat di Server)
    try {
      const serverRes = await apiFetch<{ content: string; actionLinks?: ActionLink[]; isLocalEngine?: boolean }>(
        "/api/ai/chat",
        {
          method: "POST",
          body: JSON.stringify({
            prompt: userPrompt,
            context: auditContext,
            system: instructions,
          }),
        }
      );

      if (serverRes?.content) {
        return {
          content: serverRes.content,
          isLocalEngine: false,
          actionLinks,
        };
      }
    } catch (serverErr: any) {
      console.warn("Eksekusi server AI dilewati/fallback:", serverErr?.message);
    }

    // 2. Fallback: Eksekusi langsung dari browser jika kunci lokal tersedia
    const hasCustomUrl = !!config.customBaseUrl?.trim();
    const hasValidKey = !!(config.apiKey && config.apiKey.trim().length > 3 && !config.apiKey.includes("•"));

    if (hasValidKey || (config.provider === "ollama" || config.provider === "custom" && hasCustomUrl)) {
      try {
        if (config.provider === "gemini") {
          const res = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${config.model}:generateContent?key=${config.apiKey.trim()}`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                contents: [
                  {
                    role: "user",
                    parts: [
                      {
                        text: `${instructions}\n${auditContext}\nPertanyaan pengguna: ${userPrompt}`,
                      },
                    ],
                  },
                ],
                generationConfig: {
                  temperature: config.temperature,
                  maxOutputTokens: 1500,
                },
              }),
            }
          );
          if (!res.ok) {
            const errData = await res.json().catch(() => ({}));
            throw new Error(errData?.error?.message || `HTTP ${res.status}`);
          }
          const data = await res.json();
          const reply =
            data?.candidates?.[0]?.content?.parts?.[0]?.text ||
            "Maaf, tidak ada teks jawaban yang dihasilkan dari model.";
          return {
            content: reply,
            isLocalEngine: false,
            actionLinks,
          };
        }

        if (config.provider === "claude" && !config.customBaseUrl) {
          const res = await fetch("https://api.anthropic.com/v1/messages", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-api-key": config.apiKey.trim(),
              "anthropic-version": "2023-06-01",
              "dangerously-allow-browser": "true",
            },
            body: JSON.stringify({
              model: config.model,
              max_tokens: 1500,
              system: `${instructions}\n${auditContext}`,
              messages: [{ role: "user", content: userPrompt }],
            }),
          });
          if (!res.ok) {
            const errData = await res.json().catch(() => ({}));
            throw new Error(errData?.error?.message || `HTTP ${res.status}`);
          }
          const data = await res.json();
          const reply =
            data?.content?.[0]?.text ||
            "Maaf, tidak ada respon yang diterima dari model AI.";
          return {
            content: reply,
            isLocalEngine: false,
            actionLinks,
          };
        }

        // Resolve and normalize OpenAI-compatible endpoint
        const endpoint = resolveChatEndpoint(config.customBaseUrl, config.provider);

        const headers: Record<string, string> = {
          "Content-Type": "application/json",
        };
        if (config.apiKey?.trim()) {
          headers["Authorization"] = `Bearer ${config.apiKey.trim()}`;
        }

        const requestPayload = {
          model: config.model,
          messages: [
            {
              role: "system",
              content: `${instructions}\n${auditContext}`,
            },
            { role: "user", content: userPrompt },
          ],
          temperature: config.temperature,
        };

        let reply = "";
        try {
          // 1. Coba koneksi langsung dari browser
          const res = await fetch(endpoint, {
            method: "POST",
            headers,
            body: JSON.stringify(requestPayload),
          });

          if (!res.ok) {
            const errData = await res.json().catch(() => ({}));
            throw new Error(errData?.error?.message || errData?.message || `HTTP ${res.status}`);
          }

          const data = await res.json();
          reply = data?.choices?.[0]?.message?.content || "";
        } catch (directErr: any) {
          // 2. Jika gagal karena CORS atau network browser, fallback melalui backend proxy server
          console.warn("Direct fetch failed, attempting backend proxy:", directErr);
          const proxyRes = await fetch("/api/ai/proxy-chat", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              endpoint,
              apiKey: config.apiKey,
              model: config.model,
              temperature: config.temperature,
              messages: requestPayload.messages,
            }),
          });

          if (!proxyRes.ok) {
            const errData = await proxyRes.json().catch(() => ({}));
            throw new Error(errData?.error || directErr.message || `Proxy HTTP ${proxyRes.status}`);
          }

          const data = await proxyRes.json();
          reply = data?.choices?.[0]?.message?.content || "";
        }

        if (!reply) {
          throw new Error("Tidak ada teks balasan yang diterima dari model AI.");
        }

        return {
          content: reply,
          isLocalEngine: false,
          actionLinks,
        };
      } catch (err: any) {
        console.warn("External AI call failed, falling back to local engine:", err);
        toast({
          title: "Koneksi API Gagal",
          description: `Beralih ke Analitik Lokal: ${err.message}`,
          variant: "destructive",
        });
      }
    }

    return { content, isLocalEngine: true, actionLinks };
  };

  /* ── Submit Message ── */
  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const prompt = inputQuery.trim();
    if (!prompt || isGenerating) return;

    setInputQuery("");
    const userMsgId = "user-" + Date.now();
    const assistantMsgId = "asst-" + Date.now();

    const userMessage: ChatMessage = {
      id: userMsgId,
      role: "user",
      content: prompt,
      timestamp: new Date().toLocaleTimeString("id-ID", {
        hour: "2-digit",
        minute: "2-digit",
      }),
    };

    // Update session title if first message
    const isFirst = activeSession.messages.length === 0;
    const newTitle = isFirst ? prompt.slice(0, 32) + (prompt.length > 32 ? "..." : "") : activeSession.title;

    setSessions((prev) =>
      prev.map((s) =>
        s.id === activeSessionId
          ? {
              ...s,
              title: newTitle,
              updatedAt: new Date().toISOString(),
              messages: [...s.messages, userMessage],
            }
          : s
      )
    );

    setIsGenerating(true);

    try {
      const response = await generateResponse(prompt);

      const aiMessage: ChatMessage = {
        id: assistantMsgId,
        role: "assistant",
        content: response.content,
        timestamp: new Date().toLocaleTimeString("id-ID", {
          hour: "2-digit",
          minute: "2-digit",
        }),
        actionLinks: response.actionLinks,
        isLocalEngine: response.isLocalEngine,
      };

      setSessions((prev) =>
        prev.map((s) =>
          s.id === activeSessionId
            ? {
                ...s,
                updatedAt: new Date().toISOString(),
                messages: [...s.messages, aiMessage],
              }
            : s
        )
      );
    } catch (err: any) {
      toast({
        title: "Gagal Menghasilkan Jawaban",
        description: err.message || "Terjadi kendala pada mesin analitik.",
        variant: "destructive",
      });
    } finally {
      setIsGenerating(false);
    }
  };

  const firstName = (user?.fullName || "").trim().split(/\s+/)[0] || "";
  const hasMessages = activeSession.messages.length > 0;
  const usesServerKey = !!config.apiKey;
  const modelLabel = usesServerKey ? config.model : "Mesin analitik lokal";

  const openSettings = () => {
    setTempApiKey(config.apiKey);
    setSettingsOpen(true);
  };

  const composer = (
    <form
      onSubmit={handleSubmit}
      className="rounded-[26px] bg-card p-2 dark:bg-secondary shadow-[0_0_0_1px_rgb(16_24_40/0.07),0_2px_4px_rgb(16_24_40/0.04),0_16px_40px_-16px_rgb(16_24_40/0.22)] transition-shadow focus-within:shadow-[0_0_0_1px_hsl(var(--primary)/0.45),0_0_0_4px_hsl(var(--primary)/0.1),0_16px_40px_-16px_rgb(16_24_40/0.22)] dark:shadow-[0_0_0_1px_rgb(255_255_255/0.1),0_16px_40px_-16px_rgb(0_0_0/0.7)]"
    >
      <textarea
        ref={composerRef}
        value={inputQuery}
        onChange={(e) => setInputQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            handleSubmit();
          }
        }}
        placeholder="Tanyakan sesuatu ke Tiara…"
        aria-label="Pesan untuk Tiara Assistant"
        rows={1}
        className="block max-h-[220px] min-h-[52px] w-full resize-none bg-transparent px-3.5 pb-1 pt-3 text-[15px] leading-6 text-foreground outline-none placeholder:text-muted-foreground/75"
      />
      <div className="flex items-center justify-between gap-2 px-1.5 pb-0.5 pt-1">
        <button
          type="button"
          onClick={openSettings}
          title="Pengaturan model & API key"
          className="flex h-9 min-w-0 items-center gap-2 rounded-full px-3 text-[12.5px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${usesServerKey ? "bg-emerald-500" : "bg-amber-500"}`} />
          <span className="truncate">{modelLabel}</span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-70" />
        </button>
        <div className="flex items-center gap-2.5">
          <span className="hidden text-[11.5px] text-muted-foreground/80 sm:inline">
            Enter kirim · Shift+Enter baris baru
          </span>
          <button
            type="submit"
            disabled={!inputQuery.trim() || isGenerating}
            aria-label="Kirim pesan"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground shadow-[0_6px_14px_-6px_hsl(var(--primary)/0.7)] transition-[transform,opacity,background-color] hover:brightness-110 active:scale-95 disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground/60 disabled:shadow-none"
          >
            <ArrowUp className="h-[18px] w-[18px]" strokeWidth={2.25} />
          </button>
        </div>
      </div>
    </form>
  );

  return (
    <div className="flex h-[calc(100dvh-11rem)] gap-3 overflow-hidden px-3 pb-3 sm:h-[calc(100dvh-4rem)] lg:px-6 lg:pb-4">
      {/* ── Riwayat percakapan ── */}
      <aside className="hidden w-60 shrink-0 flex-col md:flex">
        <button
          type="button"
          onClick={handleNewSession}
          className="flex h-10 items-center gap-2.5 rounded-xl bg-card px-3 text-[13.5px] font-semibold text-foreground shadow-[var(--surface-shadow)] transition-shadow hover:shadow-[var(--surface-shadow-hover)]"
        >
          <span className="grid h-6 w-6 place-items-center rounded-full bg-primary text-primary-foreground">
            <Plus className="h-3.5 w-3.5" strokeWidth={2.5} />
          </span>
          Percakapan baru
        </button>

        <div className="mt-5 flex items-center justify-between px-2 text-[10.5px] font-semibold uppercase tracking-[0.09em] text-muted-foreground/70">
          <span>Riwayat</span>
          <span>{sessions.length}</span>
        </div>

        <div className="mt-1.5 flex-1 space-y-0.5 overflow-y-auto pr-1">
          {sessions.map((sess) => {
            const active = sess.id === activeSessionId;
            return (
              <div
                key={sess.title + sess.id}
                role="button"
                tabIndex={0}
                onClick={() => setActiveSessionId(sess.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") setActiveSessionId(sess.id);
                }}
                className={`group flex h-9 cursor-pointer items-center justify-between gap-2 rounded-[10px] px-2.5 text-[13px] transition-colors ${
                  active
                    ? "bg-foreground/[0.07] font-semibold text-foreground"
                    : "text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground"
                }`}
              >
                <span className="truncate">{sess.title}</span>
                <button
                  type="button"
                  onClick={(e) => handleDeleteSession(sess.id, e)}
                  className="grid h-6 w-6 shrink-0 place-items-center rounded-md text-muted-foreground opacity-0 transition-opacity hover:bg-rose-500/10 hover:text-rose-600 focus-visible:opacity-100 group-hover:opacity-100"
                  title="Hapus percakapan"
                  aria-label={`Hapus percakapan ${sess.title}`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      </aside>

      {/* ── Area percakapan ── */}
      <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden rounded-2xl bg-card shadow-[var(--surface-shadow)]">
        <header className="flex h-14 shrink-0 items-center justify-between gap-3 px-4 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <TiaraMark className="h-7 w-7" />
            <div className="min-w-0">
              <h1 className="truncate text-[14px] font-semibold leading-tight text-foreground">
                {hasMessages ? activeSession.title : "Tiara Assistant"}
              </h1>
              <p className="truncate text-[11.5px] text-muted-foreground">Audit, distribusi &amp; pengawasan lapangan</p>
            </div>
          </div>

          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="sm"
              className="h-9 gap-1.5 rounded-full px-3 text-[12.5px] font-medium text-muted-foreground hover:text-foreground md:hidden"
              onClick={handleNewSession}
            >
              <Plus className="h-4 w-4" />
              Baru
            </Button>
            {hasMessages && (
              <Button
                variant="ghost"
                size="sm"
                className="h-9 gap-1.5 rounded-full px-3 text-[12.5px] font-medium text-muted-foreground hover:text-foreground"
                onClick={handleClearCurrentSession}
                title="Bersihkan percakapan ini"
              >
                <RotateCcw className="h-4 w-4" />
                <span className="hidden sm:inline">Bersihkan</span>
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              className="h-9 gap-1.5 rounded-full px-3 text-[12.5px] font-medium text-muted-foreground hover:text-foreground"
              onClick={openSettings}
            >
              <Settings2 className="h-4 w-4" />
              <span className="hidden sm:inline">Model AI</span>
            </Button>
          </div>
        </header>

        {!hasMessages ? (
          /* ── Layar awal: sapaan + composer di tengah ── */
          <div className="flex flex-1 flex-col items-center overflow-y-auto px-4 sm:px-6">
            <div className="my-auto w-full max-w-[720px] py-6 animate-in fade-in slide-in-from-bottom-2 duration-500 sm:pb-12">
              <div className="mb-7 flex flex-col items-center text-center">
                <TiaraMark className="h-12 w-12" />
                <h2 className="mt-4 text-[26px] font-semibold leading-tight tracking-[-0.025em] text-foreground sm:text-[34px]">
                  {greeting}{firstName ? `, ${firstName}` : ""}
                </h2>
                <p className="mt-2 max-w-md text-[14.5px] leading-relaxed text-muted-foreground">
                  Tanyakan soal audit pemasangan, perbedaan lokasi GIS, surat jalan, atau batas waktu pemasangan.
                </p>
              </div>

              {composer}

              <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {STARTER_PROMPTS.map((item, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      setInputQuery(item.prompt);
                      composerRef.current?.focus();
                    }}
                    className="group flex items-start gap-3 rounded-2xl bg-muted/60 p-3.5 text-left transition-colors hover:bg-muted"
                  >
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-card text-primary shadow-[0_0_0_1px_rgb(16_24_40/0.05),0_1px_2px_rgb(16_24_40/0.06)]">
                      <item.icon className="h-[18px] w-[18px]" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[13.5px] font-semibold text-foreground">{item.title}</span>
                      <span className="mt-0.5 line-clamp-2 block text-[12.5px] leading-relaxed text-muted-foreground">
                        {item.prompt}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <>
            {/* ── Percakapan ── */}
            <div className="flex-1 overflow-y-auto px-4 sm:px-6">
              <div className="mx-auto max-w-[760px] space-y-7 pb-8 pt-4">
                {activeSession.messages.map((msg) =>
                  msg.role === "user" ? (
                    <div key={msg.id} className="flex justify-end">
                      <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-[22px] rounded-br-lg bg-muted px-4 py-2.5 text-[15px] leading-7 text-foreground sm:max-w-[75%]">
                        {msg.content}
                      </div>
                    </div>
                  ) : (
                    <div key={msg.id} className="group/msg flex gap-3.5">
                      <TiaraMark className="mt-0.5 h-7 w-7 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <MessageContent content={msg.content} />

                        {msg.actionLinks && msg.actionLinks.length > 0 && (
                          <div className="mt-4 flex flex-wrap gap-2">
                            {msg.actionLinks.map((act, aIdx) => (
                              <button
                                key={aIdx}
                                type="button"
                                onClick={() => navigate(act.href)}
                                className="flex h-8 items-center gap-1.5 rounded-full bg-primary/[0.08] px-3 text-[12.5px] font-semibold text-primary transition-colors hover:bg-primary/[0.14]"
                              >
                                {act.icon === "map" ? (
                                  <MapPin className="h-3.5 w-3.5" />
                                ) : act.icon === "box" ? (
                                  <Package className="h-3.5 w-3.5" />
                                ) : (
                                  <ShieldCheck className="h-3.5 w-3.5" />
                                )}
                                {act.label}
                              </button>
                            ))}
                          </div>
                        )}

                        <div className="mt-2.5 flex items-center gap-1 text-muted-foreground">
                          <button
                            type="button"
                            onClick={() => handleCopyText(msg.content, msg.id)}
                            className="flex h-8 items-center gap-1.5 rounded-lg px-2 text-[12px] font-medium transition-colors hover:bg-accent hover:text-foreground"
                            aria-label="Salin jawaban"
                          >
                            {copiedId === msg.id ? (
                              <>
                                <Check className="h-3.5 w-3.5 text-emerald-600" /> Disalin
                              </>
                            ) : (
                              <>
                                <Copy className="h-3.5 w-3.5" /> Salin
                              </>
                            )}
                          </button>
                          <span className="text-[11.5px] text-muted-foreground/70">{msg.timestamp}</span>
                        </div>
                      </div>
                    </div>
                  )
                )}

                {isGenerating && (
                  <div className="flex items-center gap-3.5 animate-in fade-in">
                    <TiaraMark className="h-7 w-7 shrink-0" />
                    <div className="flex items-center gap-1.5" role="status" aria-label="Tiara sedang menulis">
                      <span className="tiara-dot" />
                      <span className="tiara-dot" style={{ animationDelay: "0.16s" }} />
                      <span className="tiara-dot" style={{ animationDelay: "0.32s" }} />
                    </div>
                  </div>
                )}

                <div ref={messagesEndRef} />
              </div>
            </div>

            {/* ── Composer ── */}
            <div className="shrink-0 px-4 pb-3 sm:px-6">
              <div className="mx-auto max-w-[760px]">
                {composer}
                <p className="mt-2 text-center text-[11.5px] text-muted-foreground/80">
                  Tiara bisa keliru. Periksa kembali data penting sebelum dipakai untuk keputusan.
                </p>
              </div>
            </div>
          </>
        )}
      </main>

      {/* ── Settings Dialog: API Key & Model Configuration ── */}
      <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <div className="flex items-center gap-2">
              <div className="p-2 rounded-lg bg-sky-500/10 text-sky-600">
                <Cpu className="w-5 h-5" />
              </div>
              <div>
                <DialogTitle className="text-base">Pengaturan Model & API Key AI</DialogTitle>
                <DialogDescription className="text-xs">
                  Konfigurasikan model AI eksternal Anda (Gemini, OpenAI, Claude, DeepSeek, atau Ollama).
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <div className="space-y-4 py-2 text-xs">
            {/* Provider Selector */}
            <div className="space-y-1.5">
              <label className="font-semibold text-foreground">Penyedia AI (Provider)</label>
              <Select
                value={config.provider}
                onValueChange={(val: AiProvider) => {
                  const defaultModel = PROVIDER_MODELS[val]?.models[0] || "gemini-1.5-pro";
                  setConfig({ ...config, provider: val, model: defaultModel });
                }}
              >
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(PROVIDER_MODELS).map(([key, p]) => (
                    <SelectItem key={key} value={key}>
                      {p.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* If Custom Provider: Name & Endpoint */}
            {config.provider === "custom" && (
              <div className="space-y-3 p-3 rounded-lg bg-muted/60">
                <div className="space-y-1.5">
                  <label className="font-semibold text-foreground">Nama Penyedia Kustom</label>
                  <Input
                    value={config.customProviderName || ""}
                    onChange={(e) =>
                      setConfig({ ...config, customProviderName: e.target.value })
                    }
                    placeholder="Contoh: Groq, OpenRouter, Together AI, vLLM"
                    className="h-9 text-xs"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="font-semibold text-foreground">Endpoint Base URL (OpenAI-Compatible)</label>
                  <Input
                    value={config.customBaseUrl || ""}
                    onChange={(e) =>
                      setConfig({ ...config, customBaseUrl: e.target.value })
                    }
                    placeholder="Contoh: https://gateway.dahono.com/v1"
                    className="h-9 text-xs font-mono"
                  />
                </div>
              </div>
            )}

            {/* Custom Base URL (if Ollama) */}
            {config.provider === "ollama" && (
              <div className="space-y-1.5">
                <label className="font-semibold text-foreground">Endpoint Base URL</label>
                <Input
                  value={config.customBaseUrl || "http://localhost:11434"}
                  onChange={(e) =>
                    setConfig({ ...config, customBaseUrl: e.target.value })
                  }
                  placeholder="http://localhost:11434"
                  className="h-9 text-xs font-mono"
                />
              </div>
            )}

            {/* Model Selector & Manual Edit */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="font-semibold text-foreground">Pilihan Model AI (Bisa Diedit Manual)</label>
                <span className="text-[10px] text-muted-foreground">Ketik bebas atau klik preset</span>
              </div>
              <Input
                value={config.model}
                onChange={(e) => setConfig({ ...config, model: e.target.value })}
                placeholder="Ketik nama model (misal: gpt-4o, gemini-1.5-pro, claude-3-7-sonnet, deepseek-chat)..."
                className="h-9 text-xs font-mono"
              />
              {/* Preset Chips */}
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="text-[10px] text-muted-foreground">Preset cepat:</span>
                {PROVIDER_MODELS[config.provider]?.models.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setConfig({ ...config, model: m })}
                    className={`text-[10px] px-2 py-0.5 rounded transition-colors cursor-pointer ${
 config.model === m
 ?"bg-primary text-primary-foreground font-medium"
 :"bg-muted/70 hover:bg-muted text-muted-foreground"
 }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            {/* API Key Input */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="font-semibold text-foreground">API Key</label>
                <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-medium">
                  {isAdmin ? "Tersinkron di Server (Semua Perangkat)" : "Tersinkron Terpusat"}
                </span>
              </div>
              <div className="relative">
                <Input
                  type={showApiKey ? "text" : "password"}
                  value={tempApiKey}
                  onChange={(e) => setTempApiKey(e.target.value)}
                  placeholder={
                    config.provider === "gemini"
                      ? "AIzaSy..."
                      : config.provider === "openai"
                      ? "sk-proj-..."
                      : config.provider === "ollama"
                      ? "Opsional untuk Ollama..."
                      : "Masukkan Kunci API..."
                  }
                  className="h-9 text-xs font-mono pr-9"
                />
                <button
                  type="button"
                  onClick={() => setShowApiKey(!showApiKey)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  {showApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="outline"
              size="sm"
              className="text-xs"
              onClick={() => setSettingsOpen(false)}
            >
              Batal
            </Button>
            <Button
              size="sm"
              disabled={isSavingConfig}
              className="text-xs bg-primary hover:bg-primary/90"
              onClick={handleSaveConfig}
            >
              {isSavingConfig ? "Menyimpan ke Server..." : "Simpan Konfigurasi"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
