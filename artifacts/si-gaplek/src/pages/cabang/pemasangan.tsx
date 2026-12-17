import { useState, useRef, useEffect, useCallback } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { motion, AnimatePresence } from "framer-motion";
import { apiFetch } from "@/lib/api";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/lib/auth-context";
import { evidenceLocation } from "@/lib/evidence-location";
import { useIsMobile } from "@/hooks/use-mobile";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Camera,
  MapPin,
  CheckCircle2,
  AlertTriangle,
  RotateCcw,
  Compass,
  Plus,
  Clock,
  ShieldCheck,
  FolderOpen,
  CameraOff,
  FileSpreadsheet,
  Check,
  RotateCw,
  SwitchCamera,
  Grid,
  Users,
  Maximize2,
  Trash2,
  Pencil,
} from "lucide-react";

interface TrackingItem {
  id: number;
  uuid: string;
  itemName: string;
  itemCode: string;
  referenceNo: string;
  status: string;
  totalQuantity: number;
  installedQuantity: number;
  remainingQuantity: number;
  branchName?: string;
  isPartial: boolean;
}

interface AllocationItem {
  allocationId: number;
  allocationUuid: string;
  quantity: number;
  plannedLatitude: string | null;
  plannedLongitude: string | null;
  status: string;
  createdAt: string;
  trackingId: number;
  trackingUuid: string;
  trackingStatus: string;
  itemName: string;
  itemCode: string;
  referenceNo: string;
  branchName?: string;
  pendingEvidenceUuid?: string | null;
  verifiedEvidenceUuid?: string | null;
  evidenceCancelled: boolean;
  installedQty: number | null;
  returnedQty: number;
  locationNote: string | null;
  rejectionReason: string | null;
}

type CaptureGps = { lat: number; lon: number; accuracy: number };

function ResubmissionNote({ point }: { point: AllocationItem }) {
  if (point.evidenceCancelled) {
    return <p className="text-xs text-muted-foreground">Bukti dibatalkan. Lengkapi jumlah dan foto untuk mengirim ulang.</p>;
  }
  return point.status === "REJECTED" ? (
    <p className="p-2 rounded-lg bg-rose-500/10 text-xs text-rose-700 dark:text-rose-300">
      Ditolak SPI: {point.rejectionReason || "Ambil ulang foto dengan lokasi GPS yang jelas."}
    </p>
  ) : null;
}

function PointHistory({ point, onCancel, cancelling }: {
  point: AllocationItem; onCancel: (point: AllocationItem) => void; cancelling: boolean;
}) {
  const [show, setShow] = useState(false);
  const verified = point.status === "VERIFIED";
  const uuid = verified ? point.verifiedEvidenceUuid : point.pendingEvidenceUuid;
  const installed = point.installedQty ?? point.quantity;
  const difference = point.quantity - installed - point.returnedQty;
  const photos = useQuery({
    queryKey: ["branch-evidence-photos", uuid],
    queryFn: ({ signal }) => apiFetch<{ before: string | null; after: string | null }>(
      `/api/branch/evidence/${encodeURIComponent(uuid!)}/photos`, { signal }),
    enabled: show && !!uuid,
    gcTime: 0,
    retry: false,
  });
  return (
    <Card className="p-4 gap-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1 min-w-0">
          <p className="text-xs text-muted-foreground">{point.referenceNo} · Titik #{point.allocationId}</p>
          <h3 className="text-sm font-semibold break-words">{point.itemName}</h3>
          {point.locationNote && <p className="text-xs break-words">{point.locationNote}</p>}
          <p className="text-xs">{installed} dari {point.quantity} unit terpasang
            {difference > 0 && ` · ${difference} unit ${verified ? "wajib diretur" : "disisihkan untuk retur"}`}
            {point.returnedQty > 0 && ` · ${point.returnedQty} unit sudah diretur`}
          </p>
        </div>
        <Badge variant="secondary" className={verified ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400"}>
          {verified ? "Terverifikasi SPI" : "Menunggu SPI"}
        </Badge>
      </div>
      <div className="flex flex-wrap gap-2">
        {uuid && <Button size="sm" variant="outline" onClick={() => setShow(!show)} aria-expanded={show}>
          <Camera className="size-4" />{show ? "Tutup foto" : "Lihat foto"}
        </Button>}
        {!verified && point.pendingEvidenceUuid && (
          <Button size="sm" variant="ghost" className="text-destructive" onClick={() => onCancel(point)} disabled={cancelling}>
            Batalkan &amp; Kirim Ulang
          </Button>
        )}
      </div>
      {show && (photos.isError ? (
        <Button variant="outline" size="sm" onClick={() => photos.refetch()}>Gagal memuat foto. Coba lagi</Button>
      ) : !photos.data ? <Skeleton className="h-28" /> : (
        <div className="grid gap-3 sm:grid-cols-2">
          {(["before", "after"] as const).map(key => {
            const label = key === "before" ? "Sebelum" : "Sesudah";
            const url = photos.data[key];
            return <figure key={key} className="text-xs">
              <figcaption className="mb-1 font-medium">{label}</figcaption>
              {url ? <img className="rounded-lg w-full max-h-96 object-contain" src={url} alt={`${label} pemasangan titik ${point.allocationId}`} /> : "Foto tidak tersedia"}
            </figure>;
          })}
        </div>
      ))}
    </Card>
  );
}

// ─── Local Storage Draft Persistence ───
const DRAFT_PREFIX = "sigaplek_evidence_draft_";

interface EvidenceDraft {
  allocationId: number;
  itemName: string;
  referenceNo: string;
  photoBeforeBase64?: string;
  photoAfterBase64?: string;
  captureTime?: string;
  gps?: CaptureGps;
  locationNote?: string;
  installedQty?: string;
  photoStage: "BEFORE" | "AFTER" | "REVIEW";
  selectedTechIds?: number[];
  customTechNames?: string;
  savedAt: string;
}

const readDraft = (key: string): EvidenceDraft | null => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

const writeDraft = (key: string, allocId: number, data: Partial<EvidenceDraft>): boolean => {
  try {
    const existing = readDraft(key) || {
      allocationId: allocId,
      itemName: "",
      referenceNo: "",
      photoStage: "BEFORE" as const,
      savedAt: new Date().toISOString(),
    };
    const updated: EvidenceDraft = {
      ...existing,
      ...data,
      allocationId: allocId,
      savedAt: new Date().toISOString(),
    };
    localStorage.setItem(key, JSON.stringify(updated));
    return true;
  } catch (err) {
    console.warn("Storage quota exceeded or error saving draft", err);
    return false;
  }
};

/** Pesan kamera yang bisa dipahami petugas, berdasarkan jenis error dari browser. */
const cameraErrorMessage = (err: unknown): string => {
  const name = (err as { name?: string } | null)?.name ?? "";
  if (typeof window !== "undefined" && !window.isSecureContext) {
    return "Kamera hanya bisa dipakai lewat alamat https.";
  }
  if (name === "NotAllowedError" || name === "SecurityError") {
    return "Izin kamera ditolak. Izinkan akses kamera untuk situs ini di pengaturan browser, lalu tekan Coba Lagi.";
  }
  if (name === "NotFoundError" || name === "OverconstrainedError") {
    return "Kamera tidak ditemukan di perangkat ini.";
  }
  if (name === "NotReadableError" || name === "AbortError") {
    return "Kamera sedang dipakai aplikasi lain. Tutup aplikasi kamera lain, lalu tekan Coba Lagi.";
  }
  return (err as { message?: string } | null)?.message || "Gagal mengaktifkan kamera.";
};

export default function CabangPemasanganPage() {
  const { user } = useAuth();
  const draftKey = (id: number) => `${DRAFT_PREFIX}${user?.id}:${user?.role}:${user?.branchId}:${id}`;
  const getEvidenceDraft = (id: number) => user ? readDraft(draftKey(id)) : null;
  const saveEvidenceDraft = (id: number, data: Partial<EvidenceDraft>) => !!user && writeDraft(draftKey(id), id, data);
  const removeEvidenceDraft = (id: number) => {
    try { localStorage.removeItem(draftKey(id)); } catch {}
  };
  const { toast } = useToast();
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const isMobile = useIsMobile();

  const [activeTab, setActiveTab] = useState<string>("allocations");
  const [allocationModalOpen, setAllocationModalOpen] = useState(false);
  const [selectedTrackingForAlloc, setSelectedTrackingForAlloc] = useState<TrackingItem | null>(null);

  // Form allocation
  const [allocQuantity, setAllocQuantity] = useState<string>("1");
  const [plannedLat, setPlannedLat] = useState<string>("");
  const [plannedLon, setPlannedLon] = useState<string>("");
  const [isGettingGpsForAlloc, setIsGettingGpsForAlloc] = useState(false);

  // Camera Studio State (Clean Dual Photos with Auto-Save Persistence)
  const [cameraModalOpen, setCameraModalOpen] = useState(false);
  const [selectedAllocation, setSelectedAllocation] = useState<AllocationItem | null>(null);
  const [photoStage, setPhotoStage] = useState<"BEFORE" | "AFTER" | "REVIEW">("BEFORE");
  const [capturedPhotoBefore, setCapturedPhotoBefore] = useState<string>("");
  const [capturedPhotoAfter, setCapturedPhotoAfter] = useState<string>("");
  const [cameraStreaming, setCameraStreaming] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [currentGps, setCurrentGps] = useState<CaptureGps | null>(null);
  const [capturedGps, setCapturedGps] = useState<CaptureGps | null>(null);
  const [locationNote, setLocationNote] = useState("");
  const displayedGps = photoStage === "REVIEW" ? capturedGps : currentGps;
  const [rotationAngle, setRotationAngle] = useState<number>(0);
  const [cameraFacingMode, setCameraFacingMode] = useState<"environment" | "user">("environment");
  const [showGridLines, setShowGridLines] = useState<boolean>(false);
  const [zoomPhoto, setZoomPhoto] = useState<{ url: string; title: string } | null>(null);
  const [draftVersion, setDraftVersion] = useState<number>(0);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  // Nomor permintaan kamera: hasil getUserMedia yang sudah kedaluwarsa (modal ditutup / kamera diganti) langsung dimatikan.
  const cameraReqRef = useRef(0);
  const captureTimeRef = useRef<string | null>(null);

  // Petugas yang mengerjakan
  const [selectedTechIds, setSelectedTechIds] = useState<number[]>([]);
  const [installedQty, setInstalledQty] = useState<string>("");
  const [customTechNames, setCustomTechNames] = useState<string>("");

  const { data: techniciansData } = useQuery<{ id: number; fullName: string; username: string; role: string }[]>({
    queryKey: ["technicians-list", user?.id, user?.branchId],
    queryFn: () => apiFetch<{ id: number; fullName: string; username: string; role: string }[]>("/api/users/technicians"),
  });
  const technicians = techniciansData || [];

  // 1. Fetch Active Trackings for Cabang
  const { data: trackingsData, isLoading: isTrackingsLoading } = useQuery({
    queryKey: ["cabang-tracking", "installation-options", user?.id],
    queryFn: () => apiFetch<{ data: TrackingItem[] }>("/api/branch/installation-options"),
  });

  const readyForAllocTrackings = trackingsData?.data ?? [];

  // 2. Fetch Allocations
  const { data: allocationsData, isLoading: isAllocationsLoading } = useQuery({
    queryKey: ["cabang-allocations", user?.id],
    queryFn: () => apiFetch<{ data: AllocationItem[] }>("/api/branch/my-allocations"),
  });

  const allocations = allocationsData?.data || [];
  const pendingEvidenceAllocations = allocations.filter(
    (a) => a.status === "PENDING" || !a.status || a.status === "REJECTED"
  );
  const completedAllocations = allocations.filter(
    (a) => a.status === "VERIFIED" || a.status === "MENUNGGU_VERIFIKASI"
  );

  // Mutation: Create Allocation
  const createAllocationMutation = useMutation({
    mutationFn: async (payload: { trackingUuid: string; quantity: number; plannedLatitude?: number; plannedLongitude?: number }) => {
      return apiFetch("/api/branch/allocations", {
        method: "POST",
        body: JSON.stringify(payload),
      });
    },
    onSuccess: () => {
      toast({
        title: "Alokasi Berhasil Dibuat",
        description: "Titik alokasi pemasangan baru telah ditambahkan.",
      });
      queryClient.invalidateQueries({ queryKey: ["cabang-tracking"] });
      queryClient.invalidateQueries({ queryKey: ["cabang-allocations"] });
      setAllocationModalOpen(false);
      setSelectedTrackingForAlloc(null);
      setAllocQuantity("1");
      setPlannedLat("");
      setPlannedLon("");
      setActiveTab("camera");
    },
    onError: (err: Error) => {
      toast({ variant: "destructive", title: "Gagal Membuat Alokasi", description: err.message });
    },
  });

  // Mutation: Submit Evidence
  const submitEvidenceMutation = useMutation({
    mutationFn: async (payload: any) => {
      return apiFetch("/api/branch/evidence", {
        method: "POST",
        body: JSON.stringify(payload),
      });
    },
    onSuccess: (data: any) => {
      if (selectedAllocation) {
        removeEvidenceDraft(selectedAllocation.allocationId);
        setDraftVersion((v) => v + 1);
      }
      toast({
        title: "Bukti Pemasangan Terkirim",
        description: data.locationMismatch
          ? "Terkirim. Terdeteksi deviasi lokasi pemasangan (mismatch)."
          : "Bukti sukses terkirim dan menunggu verifikasi auditor SPI.",
      });
      queryClient.invalidateQueries({ queryKey: ["cabang-allocations"] });
      queryClient.invalidateQueries({ queryKey: ["cabang-tracking"] });
      queryClient.invalidateQueries({ queryKey: ["branch-stocks"] });
      queryClient.invalidateQueries({ queryKey: ["gis-material-locations"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
      setActiveTab("history");
      closeCameraModal();
    },
    onError: (err: Error) => {
      toast({ variant: "destructive", title: "Gagal Kirim Bukti", description: err.message });
    },
  });

  // Mutation: Batalkan bukti yang masih menunggu verifikasi (untuk kirim ulang)
  const cancelEvidenceMutation = useMutation({
    mutationFn: async (evidenceUuid: string) => {
      return apiFetch(`/api/branch/evidence/${evidenceUuid}/cancel`, { method: "POST" });
    },
    onSuccess: (data: any) => {
      toast({
        title: "Bukti Dibatalkan",
        description: data?.message || "Stok dikembalikan. Kirim ulang bukti dengan data yang benar.",
      });
      queryClient.invalidateQueries({ queryKey: ["cabang-allocations"] });
      queryClient.invalidateQueries({ queryKey: ["cabang-tracking"] });
      queryClient.invalidateQueries({ queryKey: ["branch-stocks"] });
      queryClient.invalidateQueries({ queryKey: ["gis-material-locations"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
      setActiveTab("camera");
    },
    onError: (err: Error) => {
      toast({ variant: "destructive", title: "Gagal Membatalkan", description: err.message });
    },
  });

  const handleCancelEvidence = (alloc: AllocationItem) => {
    if (!alloc.pendingEvidenceUuid) return;
    if (!window.confirm(`Batalkan bukti titik #${alloc.allocationId} (${alloc.referenceNo})?\n${alloc.installedQty ?? alloc.quantity} unit dikembalikan ke stok. Bukti titik lain tidak berubah.`)) return;
    cancelEvidenceMutation.mutate(alloc.pendingEvidenceUuid, {
      onSuccess: () => openCameraModal({ ...alloc, status: "PENDING", pendingEvidenceUuid: null, installedQty: null, evidenceCancelled: true }),
    });
  };

  // Helper: Open Allocation Modal
  const openAllocationDialog = (t: TrackingItem) => {
    setSelectedTrackingForAlloc(t);
    setAllocQuantity(String(Math.min(1, t.remainingQuantity)));
    setPlannedLat("");
    setPlannedLon("");
    setAllocationModalOpen(true);
  };

  // Helper: Detect Current GPS for Allocation
  const detectGpsForAllocation = () => {
    if (!navigator.geolocation) {
      toast({ variant: "destructive", title: "GPS Tidak Didukung", description: "Browser tidak mendukung geolocation." });
      return;
    }
    setIsGettingGpsForAlloc(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setPlannedLat(pos.coords.latitude.toFixed(6));
        setPlannedLon(pos.coords.longitude.toFixed(6));
        setIsGettingGpsForAlloc(false);
        toast({ title: "GPS Terkunci", description: `Akurasi: ±${pos.coords.accuracy.toFixed(1)}m` });
      },
      (err) => {
        setIsGettingGpsForAlloc(false);
        toast({ variant: "destructive", title: "Gagal Mengunci GPS", description: err.message });
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  // Helper: Handle Allocation Save
  const handleSaveAllocation = () => {
    if (!selectedTrackingForAlloc) return;
    const qty = Number(allocQuantity);
    if (!Number.isSafeInteger(qty) || qty <= 0) {
      toast({ variant: "destructive", title: "Kuantitas Tidak Valid", description: "Jumlah harus lebih dari 0." });
      return;
    }
    if (qty > selectedTrackingForAlloc.remainingQuantity) {
      toast({
        variant: "destructive",
        title: "Melebihi Sisa",
        description: `Maksimal kuantitas yang dapat dialokasikan adalah ${selectedTrackingForAlloc.remainingQuantity}.`,
      });
      return;
    }

    createAllocationMutation.mutate({
      trackingUuid: selectedTrackingForAlloc.uuid,
      quantity: qty,
      plannedLatitude: plannedLat ? parseFloat(plannedLat) : undefined,
      plannedLongitude: plannedLon ? parseFloat(plannedLon) : undefined,
    });
  };

  // ─── Camera Methods ───
  const startCamera = useCallback(async (facing: "environment" | "user" = cameraFacingMode) => {
    const reqId = ++cameraReqRef.current;
    setCameraError(null);
    setCameraStreaming(false);

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }

    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error(
          window.isSecureContext
            ? "Perangkat atau browser ini tidak mendukung akses kamera langsung."
            : "Kamera hanya bisa dipakai lewat alamat https."
        );
      }

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facing },
            width: { ideal: 1280, min: 640 },
            height: { ideal: 720, min: 360 },
            aspectRatio: { ideal: 1.7777777778 },
          },
          audio: false,
        });
      } catch (firstErr) {
        // Izin ditolak tidak akan berubah dengan constraint lain — jangan minta ulang.
        if ((firstErr as { name?: string })?.name === "NotAllowedError") throw firstErr;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: facing },
            audio: false,
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        }
      }

      const video = videoRef.current;
      if (reqId !== cameraReqRef.current || !video) {
        // Modal sudah ditutup atau kamera diminta ulang selagi menunggu izin: matikan stream ini.
        stream.getTracks().forEach((track) => track.stop());
        if (reqId === cameraReqRef.current) setCameraError("Tampilan kamera belum siap. Tekan Coba Lagi.");
        return;
      }

      streamRef.current = stream;
      video.srcObject = stream;
      video.onloadedmetadata = () => {
        video.play().catch(() => undefined);
        if (reqId === cameraReqRef.current) setCameraStreaming(true);
      };
    } catch (err) {
      if (reqId === cameraReqRef.current) setCameraError(cameraErrorMessage(err));
    }
  }, [cameraFacingMode]);

  const toggleFacingMode = () => {
    const nextMode = cameraFacingMode === "environment" ? "user" : "environment";
    setCameraFacingMode(nextMode);
    startCamera(nextMode);
  };

  const stopCamera = useCallback(() => {
    cameraReqRef.current++;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraStreaming(false);
  }, []);

  // Kamera wajib mati saat halaman ditinggalkan.
  useEffect(() => {
    return () => {
      cameraReqRef.current++;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    };
  }, []);

  // GPS dipantau selama modal bukti terbuka (termasuk saat memulihkan draf), bukan hanya saat kamera menyala.
  useEffect(() => {
    if (!cameraModalOpen) return undefined;
    setCurrentGps(null);
    if (!navigator.geolocation) return undefined;
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        if (!evidenceLocation(pos.coords.latitude, pos.coords.longitude)) {
          setCurrentGps(null);
          return;
        }
        setCurrentGps({
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
        });
      },
      (err) => {
        setCurrentGps(null);
        console.warn("GPS error:", err.message);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 }
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [cameraModalOpen]);

  // Open modal with automatic draft restoration
  const openCameraModal = (alloc: AllocationItem) => {
    setSelectedAllocation(alloc);
    setRotationAngle(0);

    const draft = getEvidenceDraft(alloc.allocationId);
    setInstalledQty(draft?.installedQty ?? String(alloc.quantity));
    setLocationNote(draft?.locationNote ?? alloc.locationNote ?? "");
    setSelectedTechIds(draft?.selectedTechIds ?? []);
    setCustomTechNames(draft?.customTechNames ?? "");
    setCapturedGps(draft?.gps ?? null);
    captureTimeRef.current = draft?.captureTime ?? null;
    if (draft && draft.photoBeforeBase64) {
      setCapturedPhotoBefore(draft.photoBeforeBase64);
      if (draft.photoAfterBase64 && draft.gps && draft.captureTime) {
        setCapturedPhotoAfter(draft.photoAfterBase64);
        setPhotoStage("REVIEW");
      } else {
        setCapturedPhotoAfter("");
        setPhotoStage("AFTER");
      }
      toast({
        title: "Draf Pekerjaan Dimuat",
        description: "Foto sebelum yang tersimpan otomatis berhasil dipulihkan.",
      });
    } else {
      setCapturedPhotoBefore("");
      setCapturedPhotoAfter("");
      setPhotoStage("BEFORE");
    }

    setCameraModalOpen(true);
  };

  const closeCameraModal = () => {
    stopCamera();
    setCameraModalOpen(false);
    setSelectedAllocation(null);
  };

  const handleDiscardDraft = () => {
    if (!selectedAllocation) return;
    removeEvidenceDraft(selectedAllocation.allocationId);
    setDraftVersion((v) => v + 1);
    setCapturedPhotoBefore("");
    setCapturedPhotoAfter("");
    setCapturedGps(null);
    captureTimeRef.current = null;
    setPhotoStage("BEFORE");
    toast({
      title: "Draf Direset",
      description: "Data draf foto untuk titik ini telah dihapus.",
    });
  };

  useEffect(() => {
    if (cameraModalOpen && photoStage !== "REVIEW") {
      const t = setTimeout(() => startCamera(), 150);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [cameraModalOpen, photoStage, startCamera]);

  const getApproxKb = (b64: string) => {
    if (!b64) return "0 KB";
    const sizeInBytes = (b64.length * 3) / 4;
    const ext = b64.startsWith("data:image/webp") ? ".webp" : ".jpg";
    return `${Math.round(sizeInBytes / 1024)} KB (${ext})`;
  };

  // ─── Professional Minimalist Watermark Generator (Live Camera Only) ───
  const generateWatermarkedImage = (
    video: HTMLVideoElement,
    stage: "BEFORE" | "AFTER"
  ): string => {
    const targetWidth = 1280;
    const targetHeight = 720;
    const canvas = document.createElement("canvas");
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return "";

    const rawWidth = video.videoWidth || 1280;
    const rawHeight = video.videoHeight || 720;

    const isRotated90or270 = rotationAngle === 90 || rotationAngle === 270;

    if (isRotated90or270) {
      ctx.save();
      ctx.translate(targetWidth / 2, targetHeight / 2);
      ctx.rotate((rotationAngle * Math.PI) / 180);
      ctx.drawImage(video, -targetHeight / 2, -targetWidth / 2, targetHeight, targetWidth);
      ctx.restore();
    } else {
      if (rawHeight > rawWidth) {
        const cropHeight = Math.round(rawWidth * (9 / 16));
        const cropY = Math.max(0, Math.round((rawHeight - cropHeight) / 2));
        if (rotationAngle === 180) {
          ctx.save();
          ctx.translate(targetWidth / 2, targetHeight / 2);
          ctx.rotate(Math.PI);
          ctx.drawImage(video, 0, cropY, rawWidth, cropHeight, -targetWidth / 2, -targetHeight / 2, targetWidth, targetHeight);
          ctx.restore();
        } else {
          ctx.drawImage(video, 0, cropY, rawWidth, cropHeight, 0, 0, targetWidth, targetHeight);
        }
      } else {
        if (rotationAngle === 180) {
          ctx.save();
          ctx.translate(targetWidth / 2, targetHeight / 2);
          ctx.rotate(Math.PI);
          ctx.drawImage(video, 0, 0, rawWidth, rawHeight, -targetWidth / 2, -targetHeight / 2, targetWidth, targetHeight);
          ctx.restore();
        } else {
          ctx.drawImage(video, 0, 0, rawWidth, rawHeight, 0, 0, targetWidth, targetHeight);
        }
      }
    }

    // Watermark Info
    const isBefore = stage === "BEFORE";
    const dateStr = new Date().toLocaleString("id-ID", {
      timeZone: "Asia/Makassar",
      timeZoneName: "short",
      year: "numeric",
      month: "long",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });

    const lat = currentGps ? currentGps.lat.toFixed(6) : "Tidak Tersedia";
    const lon = currentGps ? currentGps.lon.toFixed(6) : "Tidak Tersedia";
    const acc = currentGps ? `±${currentGps.accuracy.toFixed(1)}m` : "N/A";
    const officer = user?.fullName || user?.username || "Petugas Lapangan";
    const branch = selectedAllocation?.branchName || "Cabang PDAM";
    const itemName = selectedAllocation?.itemName || "Material";
    const qty = selectedAllocation?.quantity || 1;
    const refNo = selectedAllocation?.referenceNo || "-";

    // Clean, modern frosted dark container (no cyber neon lines)
    const padX = 22;
    const padY = 22;
    const boxWidth = Math.min(targetWidth - padX * 2, 580);
    const boxHeight = 112;
    const boxX = padX;
    const boxY = targetHeight - boxHeight - padY;
    const radius = 10;

    ctx.save();
    ctx.fillStyle = "rgba(15, 23, 42, 0.78)";
    if (typeof ctx.roundRect === "function") {
      ctx.beginPath();
      ctx.roundRect(boxX, boxY, boxWidth, boxHeight, radius);
      ctx.fill();
    } else {
      ctx.fillRect(boxX, boxY, boxWidth, boxHeight);
    }

    // Clean pill badge for Stage
    const stageBadgeText = isBefore ? "SEBELUM PEMASANGAN" : "SESUDAH PEMASANGAN";
    const badgeColor = isBefore ? "#d97706" : "#059669";
    const badgeWidth = 146;
    const badgeHeight = 22;
    const badgeX = boxX + boxWidth - badgeWidth - 14;
    const badgeY = boxY + 14;

    ctx.fillStyle = badgeColor;
    if (typeof ctx.roundRect === "function") {
      ctx.beginPath();
      ctx.roundRect(badgeX, badgeY, badgeWidth, badgeHeight, 4);
      ctx.fill();
    } else {
      ctx.fillRect(badgeX, badgeY, badgeWidth, badgeHeight);
    }

    ctx.font = "bold 9.5px sans-serif";
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    ctx.fillText(stageBadgeText, badgeX + badgeWidth / 2, badgeY + 15);

    // Text Lines
    const textX = boxX + 16;
    ctx.textAlign = "left";

    // Line 1: Header Instansi
    ctx.font = "bold 12.5px sans-serif";
    ctx.fillStyle = "#ffffff";
    ctx.fillText("PERUMDAM TIRTA ARDHIA RINJANI", textX, boxY + 28);

    // Line 2: Material & Ref
    ctx.font = "normal 10.5px sans-serif";
    ctx.fillStyle = "#e2e8f0";
    ctx.fillText(`Material: ${itemName} (alokasi ${qty} unit) • Ref: ${refNo}`, textX, boxY + 52, boxWidth - 32);

    // Line 3: Petugas & Waktu
    ctx.font = "normal 10px sans-serif";
    ctx.fillStyle = "#cbd5e1";
    ctx.fillText(`Petugas: ${officer} • Cabang: ${branch} • ${dateStr}`, textX, boxY + 74, boxWidth - 32);

    // Line 4: Koordinat GPS
    ctx.font = "normal 10px sans-serif";
    ctx.fillStyle = "#94a3b8";
    ctx.fillText(`GPS: Lat ${lat}, Lon ${lon} (Akurasi: ${acc})`, textX, boxY + 95);

    ctx.restore();

    // Safari/iOS tidak bisa mengekspor WebP dan diam-diam menghasilkan PNG berukuran besar; pakai JPEG di sana.
    const webp = canvas.toDataURL("image/webp", 0.78);
    return webp.startsWith("data:image/webp") ? webp : canvas.toDataURL("image/jpeg", 0.82);
  };

  // Capture from live camera
  const handleCapture = (stage: "BEFORE" | "AFTER") => {
    if (!videoRef.current || !selectedAllocation) return;
    if (!cameraStreaming || !videoRef.current.videoWidth) {
      toast({ variant: "destructive", title: "Kamera Belum Siap", description: "Tunggu sampai gambar kamera muncul, lalu ambil foto lagi." });
      return;
    }
    if (!currentGps) {
      toast({
        variant: "destructive",
        title: "GPS Belum Terkunci",
        description: "Aktifkan lokasi (GPS) di HP dan izinkan akses lokasi untuk situs ini. Foto bukti wajib memuat koordinat.",
      });
      return;
    }
    const dataUrl = generateWatermarkedImage(videoRef.current, stage);
    if (!dataUrl) return;

    if (stage === "BEFORE") {
      setCapturedPhotoBefore(dataUrl);
      setCapturedPhotoAfter("");
      setCapturedGps(null);
      captureTimeRef.current = null;
      setPhotoStage("AFTER");
      // AUTO SAVE DRAFT TO LOCALSTORAGE
      const draftSaved = saveEvidenceDraft(selectedAllocation.allocationId, {
        itemName: selectedAllocation.itemName,
        referenceNo: selectedAllocation.referenceNo,
        photoBeforeBase64: dataUrl,
        photoAfterBase64: undefined,
        gps: undefined,
        captureTime: undefined,
        photoStage: "AFTER",
        selectedTechIds,
        customTechNames,
      });
      setDraftVersion((v) => v + 1);
      toast({
        title: "Foto 1 (Sebelum) Berhasil",
        description: draftSaved
          ? "Draf tersimpan otomatis. Lanjutkan ke Foto 2 (Sesudah)."
          : "Lanjutkan ke Foto 2 (Sesudah). Draf tidak tersimpan (memori penuh), jangan tutup halaman ini.",
      });
    } else {
      setCapturedPhotoAfter(dataUrl);
      setCapturedGps(currentGps);
      captureTimeRef.current = new Date().toISOString();
      setPhotoStage("REVIEW");
      stopCamera();
      // AUTO SAVE DRAFT TO LOCALSTORAGE
      const draftSaved = saveEvidenceDraft(selectedAllocation.allocationId, {
        photoBeforeBase64: capturedPhotoBefore,
        photoAfterBase64: dataUrl,
        gps: currentGps,
        captureTime: captureTimeRef.current,
        locationNote,
        installedQty,
        photoStage: "REVIEW",
        selectedTechIds,
        customTechNames,
      });
      setDraftVersion((v) => v + 1);
      toast({
        title: "Foto 2 (Sesudah) Berhasil",
        description: draftSaved ? "Kedua foto tersimpan. Silakan periksa sebelum mengirim."
          : "Draf tidak tersimpan. Jangan tutup halaman sebelum bukti terkirim.",
      });
    }
  };

  // Submit Evidence Photos
  const handleSubmitEvidence = () => {
    if (!selectedAllocation || !capturedPhotoBefore || !capturedPhotoAfter) {
      toast({
        variant: "destructive",
        title: "Foto Belum Lengkap",
        description: "Wajib mengambil kedua foto (Sebelum & Sesudah pemasangan).",
      });
      return;
    }

    if (!capturedGps || !evidenceLocation(capturedGps.lat, capturedGps.lon) || !captureTimeRef.current) {
      toast({
        variant: "destructive",
        title: "GPS Belum Terkunci",
        description: "Ambil ulang foto sesudah pemasangan saat GPS terkunci.",
      });
      return;
    }
    const lat = capturedGps.lat;
    const lon = capturedGps.lon;

    const selectedTechObjects = (techniciansData || []).filter((t) => selectedTechIds.includes(t.id));
    const selectedNames = selectedTechObjects.map((t) => t.fullName);
    const customNames = customTechNames.split(",").map((n) => n.trim()).filter(Boolean);
    const allNames = Array.from(new Set([...selectedNames, ...customNames]));

    if (allNames.length === 0) {
      toast({
        variant: "destructive",
        title: "Petugas Belum Diisi",
        description: "Pilih atau ketik minimal 1 nama petugas yang mengerjakan pemasangan ini.",
      });
      return;
    }

    const installedNum = Number(installedQty);
    if (!installedQty.trim() || !Number.isInteger(installedNum) || installedNum < 0 || installedNum > selectedAllocation.quantity) {
      toast({
        variant: "destructive",
        title: "Jumlah Terpasang Tidak Valid",
        description: `Isi jumlah yang benar-benar terpasang (0 sampai ${selectedAllocation.quantity}). Selisih yang tidak terpasang wajib diretur ke gudang.`,
      });
      return;
    }

    submitEvidenceMutation.mutate({
      allocationId: selectedAllocation.allocationId,
      installedQty: installedNum,
      photoBeforeBase64: capturedPhotoBefore,
      photoBase64: capturedPhotoAfter,
      latitude: lat,
      longitude: lon,
      gpsAccuracy: capturedGps.accuracy,
      clientCaptureTime: captureTimeRef.current,
      locationNote: locationNote.trim(),
      idempotencyKey: crypto.randomUUID(),
      technicianNames: allNames.join(", "),
      technicianIds: selectedTechIds.join(","),
    });
  };

  return (
    <div className={isMobile ? "p-3 space-y-4 max-w-lg mx-auto" : "p-4 md:p-8 max-w-4xl mx-auto space-y-6"}>
      {isMobile ? (
        /* ─── MOBILE NATIVE VIEW ─── */
        <div className="space-y-4 pb-24">
          {/* Mobile Hero Header */}
          <div className="p-4 rounded-3xl bg-linear-to-br from-card via-card to-muted/40 shadow-xs space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold tracking-wider uppercase text-primary px-2.5 py-0.5 rounded-full bg-primary/10">
                Pemasangan & Evidence
              </span>
              <span className="text-[11px] font-mono text-muted-foreground">
                {user?.branchName || "Cabang"}
              </span>
            </div>
            <h1 className="text-xl font-semibold text-foreground tracking-tight">Dokumentasi Lapangan</h1>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Catat alokasi titik fisik dan ambil bukti foto dengan stempel GPS & watermark resmi SPI.
            </p>
          </div>

          {/* Segmented Stage Switcher */}
          <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-muted/60 text-xs">
            <button
              type="button"
              onClick={() => setActiveTab("allocations")}
              className={`py-2 px-1 rounded-xl font-medium transition-all flex flex-col items-center gap-0.5 ${
                activeTab === "allocations"
                  ? "bg-card text-foreground font-bold shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <span className="text-[11px]">1. Siap Pasang</span>
              <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-primary/10 text-primary font-bold">
                {readyForAllocTrackings.length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("camera")}
              className={`py-2 px-1 rounded-xl font-medium transition-all flex flex-col items-center gap-0.5 ${
                activeTab === "camera"
                  ? "bg-card text-foreground font-bold shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <span className="text-[11px]">2. Ambil Foto</span>
              <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 font-bold">
                {pendingEvidenceAllocations.length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("history")}
              className={`py-2 px-1 rounded-xl font-medium transition-all flex flex-col items-center gap-0.5 ${
                activeTab === "history"
                  ? "bg-card text-foreground font-bold shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <span className="text-[11px]">3. Riwayat</span>
              <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-bold">
                {completedAllocations.length}
              </span>
            </button>
          </div>

          {/* Tab 1 Content: Material Ready to Allocate */}
          {activeTab === "allocations" && (
            <div className="space-y-3">
              {isTrackingsLoading ? (
                <div className="space-y-2">
                  <Skeleton className="h-24 w-full rounded-2xl" />
                  <Skeleton className="h-24 w-full rounded-2xl" />
                </div>
              ) : readyForAllocTrackings.length === 0 ? (
                <div className="p-8 text-center rounded-3xl bg-card text-muted-foreground space-y-2 shadow-[var(--surface-shadow)]">
                  <FolderOpen className="w-8 h-8 mx-auto text-muted-foreground/30" />
                  <p className="text-xs font-semibold text-foreground">Tidak Ada Material Siap Alokasi</p>
                  <p className="text-[11px] text-muted-foreground">
                    Semua material yang diterima sudah dialokasikan ke titik kerja atau belum ada pengiriman diterima.
                  </p>
                </div>
              ) : (
                readyForAllocTrackings.map((track) => (
                  <div
                    key={track.id}
                    className="p-4 rounded-3xl bg-card space-y-3 shadow-[var(--surface-shadow)]"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-0.5">
                        <h3 className="font-bold text-sm text-foreground">{track.itemName}</h3>
                        <p className="text-[11px] font-mono text-muted-foreground">Ref: {track.referenceNo}</p>
                      </div>
                      <Badge variant="outline" className="text-[10px] font-mono px-2 py-0.5 rounded-lg">
                        {track.itemCode}
                      </Badge>
                    </div>

                    <div className="grid grid-cols-3 gap-2 py-2 px-3 rounded-2xl bg-muted/60 text-center text-xs">
                      <div>
                        <p className="text-[10px] text-muted-foreground">Total SJ</p>
                        <p className="font-bold text-foreground text-sm">{track.totalQuantity}</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-muted-foreground">Terpasang</p>
                        <p className="font-bold text-muted-foreground text-sm">{track.installedQuantity}</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-emerald-600 dark:text-emerald-400 font-medium">Sisa Siap</p>
                        <p className="font-bold text-emerald-600 dark:text-emerald-400 text-sm">{track.remainingQuantity}</p>
                      </div>
                    </div>

                    <Button
                      onClick={() => openAllocationDialog(track)}
                      className="w-full h-10 rounded-2xl text-xs font-bold bg-primary text-primary-foreground gap-1.5 shadow-xs"
                    >
                      <Plus className="w-4 h-4" />
                      Tetapkan Titik Pasang ({track.remainingQuantity} Tersedia)
                    </Button>
                  </div>
                ))
              )}
            </div>
          )}

          {/* Tab 2 Content: Pending Evidence */}
          {activeTab === "camera" && (
            <div className="space-y-3" key={`draft-grid-mobile-${draftVersion}`}>
              {isAllocationsLoading ? (
                <div className="space-y-2">
                  <Skeleton className="h-24 w-full rounded-2xl" />
                  <Skeleton className="h-24 w-full rounded-2xl" />
                </div>
              ) : pendingEvidenceAllocations.length === 0 ? (
                <div className="p-8 text-center rounded-3xl bg-card text-muted-foreground space-y-2 shadow-[var(--surface-shadow)]">
                  <Camera className="w-8 h-8 mx-auto text-muted-foreground/30" />
                  <p className="text-xs font-semibold text-foreground">Semua Titik Sudah Didokumentasikan</p>
                  <p className="text-[11px] text-muted-foreground">
                    Silakan buat alokasi titik baru dari tab "1. Siap Pasang" jika ada material yang baru dikerjakan.
                  </p>
                </div>
              ) : (
                pendingEvidenceAllocations.map((alloc) => {
                  const draft = getEvidenceDraft(alloc.allocationId);
                  const hasDraftBefore = !!draft?.photoBeforeBase64;
                  const hasDraftAfter = !!draft?.photoAfterBase64;

                  return (
                    <div
                      key={alloc.allocationId}
                      className="p-4 rounded-3xl bg-card space-y-3 shadow-[var(--surface-shadow)]"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="space-y-0.5">
                          <h3 className="font-bold text-sm text-foreground">{alloc.itemName}</h3>
                          <p className="text-[11px] font-mono text-muted-foreground">{alloc.referenceNo} · Titik #{alloc.allocationId}</p>
                          {alloc.locationNote && <p className="text-xs break-words">{alloc.locationNote}</p>}
                        </div>
                        <Badge variant="secondary" className="text-[10px] font-bold px-2 py-0.5 rounded-lg">
                          {alloc.quantity} unit
                        </Badge>
                      </div>

                      {alloc.plannedLatitude && alloc.plannedLongitude && (
                        <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-muted/60 text-[11px] font-mono text-muted-foreground">
                          <MapPin className="w-3.5 h-3.5 text-primary shrink-0" />
                          <span>Target: {alloc.plannedLatitude}, {alloc.plannedLongitude}</span>
                        </div>
                      )}

                      {hasDraftBefore && (
                        <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-[11px] font-medium">
                          <Check className="w-3.5 h-3.5 shrink-0" />
                          <span>Draf Foto Sebelum Tersimpan {hasDraftAfter ? "& Sesudah Siap" : ""}</span>
                        </div>
                      )}

                      <ResubmissionNote point={alloc} />

                      <Button
                        onClick={() => openCameraModal(alloc)}
                        className="w-full h-11 rounded-2xl text-xs font-bold bg-primary text-primary-foreground gap-2 shadow-xs"
                      >
                        <Camera className="w-4 h-4" />
                        {hasDraftBefore ? "Lanjutkan Dokumentasi (Draf)" : "Ambil Foto Watermark GPS"}
                      </Button>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* Tab 3 Content: History */}
          {activeTab === "history" && (
            <div className="space-y-2.5">
              {completedAllocations.length === 0 ? (
                <div className="p-8 text-center rounded-3xl bg-card text-muted-foreground space-y-2 shadow-[var(--surface-shadow)]">
                  <ShieldCheck className="w-8 h-8 mx-auto text-muted-foreground/30" />
                  <p className="text-xs font-semibold text-foreground">Belum Ada Bukti Selesai</p>
                </div>
              ) : (
                completedAllocations.map(alloc => <PointHistory key={alloc.allocationId} point={alloc}
                  onCancel={handleCancelEvidence} cancelling={cancelEvidenceMutation.isPending} />)
              )}
            </div>
          )}
        </div>
      ) : (
        /* ─── DESKTOP VIEW ─── */
        <>
          {/* Header */}
          <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-foreground">Pemasangan & Dokumentasi</h1>
              <p className="text-muted-foreground text-sm mt-0.5">
                Kelola alokasi titik pemasangan material dan unggah bukti fisik dengan watermark resmi.
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              className="gap-2 self-start sm:self-auto text-xs"
              onClick={() => setLocation("/laporan/pemasangan-aksesoris")}
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
              Format Laporan Pemasangan (Excel)
            </Button>
          </motion.div>

          {/* Tabs */}
          <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
            <TabsList className="grid grid-cols-3 w-full max-w-md bg-muted/60 p-1">
              <TabsTrigger value="allocations" className="text-xs font-medium">
                1. Alokasi Titik
              </TabsTrigger>
              <TabsTrigger value="camera" className="text-xs font-medium">
                2. Foto Pemasangan
              </TabsTrigger>
              <TabsTrigger value="history" className="text-xs font-medium">
                3. Riwayat
              </TabsTrigger>
            </TabsList>

        {/* ─── TAB 1: ALOKASI TITIK ─── */}
        <TabsContent value="allocations" className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-foreground">Material Diterima (Siap Dialokasikan)</h2>
              <p className="text-xs text-muted-foreground">Pilih material untuk membagi pemasangan ke satu atau beberapa titik fisik.</p>
            </div>
          </div>

          {isTrackingsLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-20 w-full rounded-xl" />
              <Skeleton className="h-20 w-full rounded-xl" />
            </div>
          ) : readyForAllocTrackings.length === 0 ? (
            <Card className="border-dashed p-8 text-center bg-muted/60">
              <FolderOpen className="w-10 h-10 mx-auto text-muted-foreground/30 mb-2" />
              <p className="font-medium text-sm text-foreground">Belum Ada Material yang Membutuhkan Alokasi</p>
              <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto">
                Pastikan transaksi pengeluaran gudang sudah berstatus diterima pada menu "Terima Barang".
              </p>
            </Card>
          ) : (
            <div className="grid gap-3">
              {readyForAllocTrackings.map((track) => (
                <Card key={track.id} className="p-4 shadow-[var(--surface-shadow)] border-0 bg-card hover:bg-muted/30 transition-colors">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-base text-foreground">{track.itemName}</span>
                        <Badge variant="outline" className="text-[11px] font-mono">
                          {track.itemCode}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground font-mono">Ref Transaksi: {track.referenceNo}</p>
                      <div className="flex items-center gap-3 text-xs pt-1">
                        <span className="text-muted-foreground">
                          Total: <strong className="text-foreground">{track.totalQuantity}</strong>
                        </span>
                        <span className="text-muted-foreground">
                          Terpasang: <strong className="text-foreground">{track.installedQuantity}</strong>
                        </span>
                        <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                          Sisa: {track.remainingQuantity}
                        </span>
                      </div>
                    </div>

                    <Button onClick={() => openAllocationDialog(track)} className="gap-2 shrink-0 shadow-sm">
                      <Plus className="w-4 h-4" />
                      Buat Alokasi Titik
                    </Button>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        {/* ─── TAB 2: FOTO PEMASANGAN ─── */}
        <TabsContent value="camera" className="space-y-4">
          <div>
            <h2 className="text-base font-semibold text-foreground">Alokasi Siap Didokumentasikan</h2>
            <p className="text-xs text-muted-foreground">
              Pilih titik alokasi di bawah untuk mengambil atau melanjutkan foto dokumentasi fisik.
            </p>
          </div>

          {isAllocationsLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-20 w-full rounded-xl" />
              <Skeleton className="h-20 w-full rounded-xl" />
            </div>
          ) : pendingEvidenceAllocations.length === 0 ? (
            <Card className="border-dashed p-8 text-center bg-muted/60">
              <Camera className="w-10 h-10 mx-auto text-muted-foreground/30 mb-2" />
              <p className="font-medium text-sm text-foreground">Tidak Ada Alokasi yang Menunggu Foto</p>
              <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto">
                Silakan buat alokasi terlebih dahulu pada tab "1. Alokasi Titik".
              </p>
            </Card>
          ) : (
            <div className="grid sm:grid-cols-2 gap-3" key={`draft-grid-${draftVersion}`}>
              {pendingEvidenceAllocations.map((alloc) => {
                const draft = getEvidenceDraft(alloc.allocationId);
                const hasDraftBefore = !!draft?.photoBeforeBase64;
                const hasDraftAfter = !!draft?.photoAfterBase64;

                return (
                  <Card
                    key={alloc.allocationId}
                    className="p-4 shadow-[var(--surface-shadow)] border-0 bg-card hover:bg-muted/30 transition-all flex flex-col justify-between"
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="font-semibold text-sm text-foreground">{alloc.itemName}</h3>
                        <Badge variant="secondary" className="text-[11px] font-mono">
                          {alloc.quantity} unit
                        </Badge>
                      </div>

                      <p className="text-xs text-muted-foreground font-mono">{alloc.referenceNo} · Titik #{alloc.allocationId}</p>
                      {alloc.locationNote && <p className="text-xs break-words">{alloc.locationNote}</p>}

                      {alloc.plannedLatitude && alloc.plannedLongitude && (
                        <div className="flex items-center gap-1 text-[11px] text-muted-foreground font-mono">
                          <MapPin className="w-3 h-3 text-primary shrink-0" />
                          Target: {alloc.plannedLatitude}, {alloc.plannedLongitude}
                        </div>
                      )}

                      {/* Status Draf Tersimpan Otomatis */}
                      {hasDraftBefore && (
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">
                          <Check className="w-3 h-3 shrink-0" />
                          <span>Draf: Foto Sebelum Tersimpan {hasDraftAfter ? "& Sesudah Siap" : ""}</span>
                        </div>
                      )}

                      <ResubmissionNote point={alloc} />
                    </div>

                    <Button
                      onClick={() => openCameraModal(alloc)}
                      className="mt-4 w-full gap-2 bg-primary hover:bg-primary/90 shadow-sm"
                    >
                      <Camera className="w-4 h-4" />
                      {hasDraftBefore ? "Lanjutkan Dokumentasi (Draf)" : "Buka Kamera Dokumentasi"}
                    </Button>
                  </Card>
                );
              })}
            </div>
          )}
        </TabsContent>

        {/* ─── TAB 3: RIWAYAT ─── */}
        <TabsContent value="history" className="space-y-4">
          <div>
            <h2 className="text-base font-semibold text-foreground">Riwayat bukti pemasangan</h2>
            <p className="text-xs text-muted-foreground">Pantau status persetujuan auditor SPI terhadap bukti yang telah dikirim.</p>
          </div>

          {completedAllocations.length === 0 ? (
            <Card className="border-dashed p-8 text-center bg-muted/60">
              <ShieldCheck className="w-10 h-10 mx-auto text-muted-foreground/30 mb-2" />
              <p className="font-medium text-sm text-foreground">Belum Ada Bukti yang Terkirim</p>
            </Card>
          ) : (
            <div className="grid gap-2">
              {completedAllocations.map(alloc => <PointHistory key={alloc.allocationId} point={alloc}
                onCancel={handleCancelEvidence} cancelling={cancelEvidenceMutation.isPending} />)}
            </div>
          )}
        </TabsContent>
      </Tabs>
      </>
      )}

      {/* ─── MODAL BUAT ALOKASI ─── */}
      <Dialog open={allocationModalOpen} onOpenChange={setAllocationModalOpen}>
        <DialogContent className="max-w-md border-0 shadow-xl bg-card rounded-2xl">
          <DialogHeader>
            <DialogTitle>Buat Alokasi Titik Pemasangan</DialogTitle>
          </DialogHeader>

          {selectedTrackingForAlloc && (
            <div className="space-y-4 py-2">
              <div className="p-3 rounded-xl bg-muted/60 space-y-1">
                <p className="text-xs text-muted-foreground">Material Terpilih:</p>
                <p className="font-semibold text-sm text-foreground">{selectedTrackingForAlloc.itemName}</p>
                <div className="flex items-center justify-between text-xs pt-1 text-muted-foreground">
                  <span>Ref: {selectedTrackingForAlloc.referenceNo}</span>
                  <span className="text-emerald-600 font-semibold">
                    Sisa Tersedia: {selectedTrackingForAlloc.remainingQuantity}
                  </span>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label>Jumlah unit di titik ini *</Label>
                <Input
                  type="number"
                  min="1"
                  max={selectedTrackingForAlloc.remainingQuantity}
                  value={allocQuantity}
                  onChange={(e) => setAllocQuantity(e.target.value)}
                  className="font-mono"
                />
              </div>

              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between">
                  <Label>Titik Koordinat Rencana (Opsional)</Label>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 text-xs gap-1 text-primary"
                    onClick={detectGpsForAllocation}
                    disabled={isGettingGpsForAlloc}
                  >
                    <Compass className="w-3.5 h-3.5" />
                    {isGettingGpsForAlloc ? "Mengunci GPS..." : "Kunci GPS Saat Ini"}
                  </Button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Input
                    placeholder="Latitude (Contoh: -8.584)"
                    value={plannedLat}
                    onChange={(e) => setPlannedLat(e.target.value)}
                    className="font-mono"
                  />
                  <Input
                    placeholder="Longitude (Contoh: 116.109)"
                    value={plannedLon}
                    onChange={(e) => setPlannedLon(e.target.value)}
                    className="font-mono"
                  />
                </div>
              </div>
            </div>
          )}

          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setAllocationModalOpen(false)}>
              Batal
            </Button>
            <Button
              onClick={handleSaveAllocation}
              disabled={createAllocationMutation.isPending || !allocQuantity || parseInt(allocQuantity) <= 0}
            >
              {createAllocationMutation.isPending ? "Menyimpan..." : "Simpan Alokasi"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── LIVE CAMERA STUDIO & DRAFT PERSISTENCE MODAL (CLEAN & MINIMALIST) ─── */}
      <Dialog open={cameraModalOpen} onOpenChange={(o) => !o && closeCameraModal()}>
        <DialogContent className="max-w-2xl p-0 overflow-hidden border-0 shadow-2xl bg-neutral-950 text-neutral-100 rounded-2xl md:rounded-3xl max-h-[94vh] flex flex-col w-[96vw]">
          <DialogTitle className="sr-only">Foto bukti pemasangan</DialogTitle>
          {/* Header Bar */}
          <div className="p-4 pb-2 bg-neutral-900/60 shrink-0 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                  <span>Dokumentasi Pemasangan</span>
                </h3>
                <p className="text-xs text-neutral-400 mt-0.5 truncate max-w-xs sm:max-w-md">
                  Titik #{selectedAllocation?.allocationId} · {selectedAllocation?.itemName} ({selectedAllocation?.quantity} unit)
                </p>
              </div>

              {/* GPS Telemetry Pill */}
              <div className="flex items-center gap-2">
                {displayedGps ? (
                  <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-950/60 text-emerald-400 text-[11px] font-mono">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                    <span>GPS ±{displayedGps.accuracy.toFixed(0)}m</span>
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-950/60 text-amber-400 text-[11px] font-mono">
                    <Compass className="w-3 h-3 animate-spin shrink-0" />
                    <span>Mencari GPS...</span>
                  </div>
                )}
              </div>
            </div>

            {/* Clean Segmented Step Indicator */}
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-neutral-900 text-xs">
              <button
                type="button"
                onClick={() => {
                  setPhotoStage("BEFORE");
                  startCamera();
                }}
                className={`py-1.5 px-2 rounded-lg text-center font-medium transition-all flex items-center justify-center gap-1.5 ${
                  photoStage === "BEFORE"
                    ? "bg-white text-neutral-950 shadow-sm"
                    : capturedPhotoBefore
                    ? "text-emerald-400 hover:bg-neutral-800"
                    : "text-neutral-400 hover:bg-neutral-800"
                }`}
              >
                {capturedPhotoBefore && <Check className="w-3.5 h-3.5" />}
                <span className="truncate">1. Sebelum</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (capturedPhotoBefore) {
                    setPhotoStage("AFTER");
                    startCamera();
                  }
                }}
                disabled={!capturedPhotoBefore}
                className={`py-1.5 px-2 rounded-lg text-center font-medium transition-all flex items-center justify-center gap-1.5 ${
                  photoStage === "AFTER"
                    ? "bg-white text-neutral-950 shadow-sm"
                    : capturedPhotoAfter
                    ? "text-emerald-400 hover:bg-neutral-800"
                    : capturedPhotoBefore
                    ? "text-neutral-300 hover:bg-neutral-800"
                    : "text-neutral-600 cursor-not-allowed"
                }`}
              >
                {capturedPhotoAfter && <Check className="w-3.5 h-3.5" />}
                <span className="truncate">2. Sesudah</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (capturedPhotoBefore && capturedPhotoAfter) {
                    setPhotoStage("REVIEW");
                    stopCamera();
                  }
                }}
                disabled={!capturedPhotoBefore || !capturedPhotoAfter}
                className={`py-1.5 px-2 rounded-lg text-center font-medium transition-all flex items-center justify-center gap-1.5 ${
                  photoStage === "REVIEW"
                    ? "bg-white text-neutral-950 shadow-sm"
                    : capturedPhotoBefore && capturedPhotoAfter
                    ? "text-neutral-300 hover:bg-neutral-800"
                    : "text-neutral-600 cursor-not-allowed"
                }`}
              >
                <span className="truncate">3. Konfirmasi</span>
              </button>
            </div>
          </div>

          {/* Body Content */}
          <div className="p-4 overflow-y-auto flex-1 space-y-4">
            {photoStage !== "REVIEW" ? (
              <>
                {/* Viewfinder Studio (Clean 16:9 Viewport) */}
                <div className="relative aspect-video w-full rounded-2xl overflow-hidden bg-black flex items-center justify-center shadow-lg">
                  {cameraError ? (
                    <div className="p-6 text-center text-white space-y-3">
                      <CameraOff className="w-10 h-10 mx-auto text-neutral-500" />
                      <p className="text-xs text-neutral-400">{cameraError}</p>
                      <div className="flex items-center justify-center">
                        <Button variant="secondary" size="sm" onClick={() => startCamera()} className="text-xs">
                          Coba Lagi
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <video
                        ref={videoRef}
                        autoPlay
                        playsInline
                        muted
                        style={
                          rotationAngle !== 0
                            ? {
                                transform: `rotate(${rotationAngle}deg)`,
                                transformOrigin: "center center",
                                width: rotationAngle === 90 || rotationAngle === 270 ? "56.25%" : "100%",
                                height: rotationAngle === 90 || rotationAngle === 270 ? "177.78%" : "100%",
                                objectFit: "cover",
                              }
                            : { width: "100%", height: "100%", objectFit: "cover" }
                        }
                        className="transition-transform duration-200"
                      />

                      {/* Subtle Grid Lines (Optional) */}
                      {showGridLines && (
                        <div className="absolute inset-0 pointer-events-none">
                          <div className="absolute inset-y-0 left-1/3 w-px bg-white/15" />
                          <div className="absolute inset-y-0 right-1/3 w-px bg-white/15" />
                          <div className="absolute inset-x-0 top-1/3 h-px bg-white/15" />
                          <div className="absolute inset-x-0 bottom-1/3 h-px bg-white/15" />
                        </div>
                      )}

                      {/* Top Overlay Badge */}
                      <div className="absolute top-3 inset-x-3 flex items-center justify-between pointer-events-none">
                        <div className="px-3 py-1 rounded-full bg-black/60 backdrop-blur-md text-white text-xs font-medium flex items-center gap-2">
                          <span
                            className={`w-2 h-2 rounded-full ${
                              photoStage === "BEFORE" ? "bg-amber-400" : "bg-emerald-400"
                            }`}
                          />
                          <span>
                            {photoStage === "BEFORE" ? "Foto 1: Kondisi Sebelum Pasang" : "Foto 2: Hasil Sesudah Pasang"}
                          </span>
                        </div>

                        {rotationAngle !== 0 && (
                          <div className="px-2 py-0.5 rounded-full bg-black/60 backdrop-blur-md text-[10px] text-neutral-300 font-mono">
                            {rotationAngle}°
                          </div>
                        )}
                      </div>

                      {/* Floating Thumbnail: Foto Sebelum (jika sedang di tahap AFTER) */}
                      {photoStage === "AFTER" && capturedPhotoBefore && (
                        <div className="absolute bottom-3 left-3 pointer-events-auto">
                          <button
                            type="button"
                            onClick={() => {
                              setPhotoStage("BEFORE");
                              startCamera();
                            }}
                            className="flex items-center gap-2 p-1.5 pr-2.5 rounded-xl bg-black/75 backdrop-blur-md text-white hover:bg-black/90 transition-all text-left shadow-lg group"
                            title="Klik untuk melihat atau mengubah foto sebelum"
                          >
                            <img
                              src={capturedPhotoBefore}
                              alt="Foto Sebelum"
                              className="w-12 h-8 rounded-lg object-cover"
                            />
                            <div>
                              <div className="flex items-center gap-1 text-[11px] font-semibold text-emerald-400">
                                <Check className="w-3 h-3" />
                                <span>Sebelum Tersimpan</span>
                              </div>
                              <span className="text-[10px] text-neutral-400 group-hover:text-white transition-colors flex items-center gap-0.5">
                                <Pencil className="w-2.5 h-2.5" /> Ganti / Foto Ulang
                              </span>
                            </div>
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>

                {/* Shutter & Studio Camera Controls */}
                <div className="flex items-center justify-between px-2 pt-1">
                  {/* Left: Flip camera */}
                  <div className="flex items-center">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={toggleFacingMode}
                      className="w-10 h-10 rounded-full bg-neutral-900 text-neutral-300 hover:text-white hover:bg-neutral-800"
                      title="Ganti Kamera Belakang / Depan"
                    >
                      <SwitchCamera className="w-4 h-4" />
                    </Button>
                  </div>

                  {/* Center: Tactile Shutter Button */}
                  <div className="flex flex-col items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleCapture(photoStage)}
                      disabled={!cameraStreaming}
                      aria-label={photoStage === "BEFORE" ? "Ambil foto sebelum pemasangan" : "Ambil foto sesudah pemasangan"}
                      className={`w-16 h-16 rounded-full border-2 border-white/80 p-1 flex items-center justify-center transition-all ${
                        cameraStreaming
                          ? "opacity-100 hover:scale-105 active:scale-90"
                          : "opacity-40 cursor-not-allowed"
                      }`}
                    >
                      <div
                        className={`w-full h-full rounded-full transition-colors ${
                          photoStage === "BEFORE" ? "bg-amber-500" : "bg-emerald-500"
                        }`}
                      />
                    </button>
                    <span className="text-[11px] text-neutral-400 font-medium">
                      {photoStage === "BEFORE" ? "Jepret Foto 1" : "Jepret Foto 2"}
                    </span>
                  </div>

                  {/* Right: Rotate & Grid options */}
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => setRotationAngle((prev) => (prev + 90) % 360)}
                      className="w-10 h-10 rounded-full bg-neutral-900 text-neutral-300 hover:text-white hover:bg-neutral-800"
                      title="Putar Orientasi 90°"
                    >
                      <RotateCw className="w-4 h-4" />
                    </Button>

                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => setShowGridLines(!showGridLines)}
                      className={`w-10 h-10 rounded-full transition-colors ${
                        showGridLines
                          ? "bg-white text-neutral-950"
                          : "bg-neutral-900 text-neutral-300 hover:text-white hover:bg-neutral-800"
                      }`}
                      title="Bantuan Garis Grid"
                    >
                      <Grid className="w-4 h-4" />
                    </Button>
                  </div>
                </div>

                {/* Subtext info */}
                <div className="flex items-center justify-between text-[11px] text-neutral-400 px-2 pt-1">
                  <span>Draf tersimpan otomatis saat foto diambil</span>
                  {capturedPhotoBefore && (
                    <button
                      type="button"
                      onClick={handleDiscardDraft}
                      className="text-neutral-500 hover:text-rose-400 transition-colors flex items-center gap-1"
                    >
                      <Trash2 className="w-3 h-3" /> Hapus Draf
                    </button>
                  )}
                </div>
              </>
            ) : (
              /* ─── REVIEW & CONFIRMATION SCREEN ─── */
              <div className="space-y-4">
                <div className="p-3 rounded-xl bg-neutral-900 text-xs flex items-center justify-between">
                  <div className="flex items-center gap-2 text-neutral-300">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>Kedua foto bukti fisik telah siap dan tersimpan di draf.</span>
                  </div>
                  <Badge variant="outline" className="text-[10px] text-emerald-400 border-0 bg-emerald-950/40">
                    Siap Kirim
                  </Badge>
                </div>

                {/* Side-by-Side Dual Photos */}
                <div className="grid sm:grid-cols-2 gap-3">
                  {/* Foto 1: Sebelum */}
                  <div className="p-3 rounded-2xl bg-neutral-900 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-xs text-white flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-amber-400" />
                        1. Sebelum Pemasangan
                      </span>
                      <span className="text-[10px] text-neutral-400 font-mono">
                        {getApproxKb(capturedPhotoBefore)}
                      </span>
                    </div>

                    <div
                      className="relative aspect-video rounded-xl overflow-hidden bg-black cursor-pointer group"
                      onClick={() =>
                        setZoomPhoto({
                          url: capturedPhotoBefore,
                          title: "Foto 1: Sebelum Pemasangan (Kondisi Awal)",
                        })
                      }
                    >
                      <img
                        src={capturedPhotoBefore}
                        alt="Foto Sebelum Pemasangan"
                        className="w-full h-full object-cover transition-transform group-hover:scale-105"
                      />
                      <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                        <Maximize2 className="w-5 h-5 text-white" />
                      </div>
                    </div>

                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="w-full text-xs text-neutral-300 hover:text-white hover:bg-neutral-800 h-8 gap-1.5"
                      onClick={() => setPhotoStage("BEFORE")}
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Ganti / Foto Ulang Sebelum
                    </Button>
                  </div>

                  {/* Foto 2: Sesudah */}
                  <div className="p-3 rounded-2xl bg-neutral-900 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-xs text-white flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-emerald-400" />
                        2. Sesudah Pemasangan
                      </span>
                      <span className="text-[10px] text-neutral-400 font-mono">
                        {getApproxKb(capturedPhotoAfter)}
                      </span>
                    </div>

                    <div
                      className="relative aspect-video rounded-xl overflow-hidden bg-black cursor-pointer group"
                      onClick={() =>
                        setZoomPhoto({
                          url: capturedPhotoAfter,
                          title: "Foto 2: Sesudah Pemasangan (Hasil Akhir)",
                        })
                      }
                    >
                      <img
                        src={capturedPhotoAfter}
                        alt="Foto Sesudah Pemasangan"
                        className="w-full h-full object-cover transition-transform group-hover:scale-105"
                      />
                      <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                        <Maximize2 className="w-5 h-5 text-white" />
                      </div>
                    </div>

                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="w-full text-xs text-neutral-300 hover:text-white hover:bg-neutral-800 h-8 gap-1.5"
                      onClick={() => setPhotoStage("AFTER")}
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Ganti / Foto Ulang Sesudah
                    </Button>
                  </div>
                </div>

                {/* Jumlah benar-benar terpasang — selisih wajib retur */}
                <div className="p-3.5 rounded-2xl bg-neutral-900 space-y-2">
                  <Label htmlFor="installation-location" className="text-xs font-semibold text-white">Lokasi jaringan atau nomor SR</Label>
                  <Input id="installation-location" value={locationNote} maxLength={300} placeholder="Misalnya: Jl. Merdeka, SR 123"
                    className="text-xs h-9 bg-neutral-950 border-0 text-white placeholder:text-neutral-500 rounded-xl"
                    onChange={e => setLocationNote(e.target.value)}
                    onBlur={() => selectedAllocation && saveEvidenceDraft(selectedAllocation.allocationId, { locationNote })} />
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-semibold text-white flex items-center gap-1.5">
                      <Check className="w-3.5 h-3.5 text-neutral-400" />
                      Jumlah Terpasang
                    </Label>
                    <span className="text-[10px] text-neutral-400">dari {selectedAllocation?.quantity ?? 0} dialokasikan</span>
                  </div>
                  <Input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={selectedAllocation?.quantity ?? 0}
                    placeholder={`0 - ${selectedAllocation?.quantity ?? 0}`}
                    value={installedQty}
                    onChange={(e) => setInstalledQty(e.target.value)}
                    onBlur={() => selectedAllocation && saveEvidenceDraft(selectedAllocation.allocationId, { installedQty })}
                    className="text-xs h-9 bg-neutral-950 border-0 text-white placeholder:text-neutral-500 rounded-xl"
                  />
                  {selectedAllocation && installedQty !== "" && Number(installedQty) >= 0 && Number(installedQty) < selectedAllocation.quantity && (
                    <p className="text-[11px] text-amber-400">
                      Selisih {selectedAllocation.quantity - Number(installedQty)} unit wajib diretur ke gudang dalam 7 hari setelah diverifikasi.
                    </p>
                  )}
                </div>

                {/* Petugas / Teknisi yang Mengerjakan */}
                <div className="p-3.5 rounded-2xl bg-neutral-900 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-semibold text-white flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5 text-neutral-400" />
                      Petugas / Teknisi Lapangan
                    </Label>
                    <span className="text-[10px] text-neutral-400">Wajib Diisi</span>
                  </div>

                  {technicians.length > 0 && (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-28 overflow-y-auto p-1 rounded-xl bg-neutral-950">
                      {technicians.map((t) => (
                        <label
                          key={t.id}
                          className="flex items-center gap-2 p-1.5 rounded-lg text-xs cursor-pointer hover:bg-neutral-800 text-neutral-300 transition-colors"
                        >
                          <input
                            type="checkbox"
                            className="rounded border-neutral-700 bg-neutral-800 text-emerald-500 focus:ring-0"
                            checked={selectedTechIds.includes(t.id)}
                            onChange={(e) => {
                              const updated = e.target.checked
                                ? [...selectedTechIds, t.id]
                                : selectedTechIds.filter((id) => id !== t.id);
                              setSelectedTechIds(updated);
                              if (selectedAllocation) {
                                saveEvidenceDraft(selectedAllocation.allocationId, {
                                  selectedTechIds: updated,
                                  customTechNames,
                                });
                              }
                            }}
                          />
                          <span className="truncate">{t.fullName}</span>
                        </label>
                      ))}
                    </div>
                  )}

                  <Input
                    placeholder="Nama teknisi / tim lapangan tambahan (pisahkan koma)..."
                    value={customTechNames}
                    onChange={(e) => {
                      setCustomTechNames(e.target.value);
                      if (selectedAllocation) {
                        saveEvidenceDraft(selectedAllocation.allocationId, {
                          selectedTechIds,
                          customTechNames: e.target.value,
                        });
                      }
                    }}
                    className="text-xs h-9 bg-neutral-950 border-0 text-white placeholder:text-neutral-500 rounded-xl"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Footer Bar */}
          <div className="p-4 bg-neutral-900/60 shrink-0 flex items-center justify-between gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={closeCameraModal}
              className="text-xs text-neutral-400 hover:text-white"
            >
              Tutup
            </Button>

            {photoStage === "REVIEW" && (
              <Button
                onClick={handleSubmitEvidence}
                disabled={submitEvidenceMutation.isPending}
                className="gap-2 shadow-md text-xs h-9 px-4 rounded-xl"
              >
                <ShieldCheck className="w-4 h-4" />
                {submitEvidenceMutation.isPending ? "Mengunggah..." : "Kirim Bukti ke Auditor SPI"}
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* ─── IMAGE ZOOM PREVIEW LIGHTBOX ─── */}
      <Dialog open={!!zoomPhoto} onOpenChange={(o) => !o && setZoomPhoto(null)}>
        <DialogContent className="max-w-3xl p-0 overflow-hidden bg-black border-0 rounded-2xl">
          <DialogTitle className="sr-only">Pratinjau foto bukti</DialogTitle>
          <div className="p-3 bg-neutral-900 flex items-center justify-between text-white text-xs">
            <span>{zoomPhoto?.title}</span>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setZoomPhoto(null)}
              className="h-7 px-2 text-neutral-400 hover:text-white"
            >
              Tutup
            </Button>
          </div>
          {zoomPhoto && (
            <div className="p-2 flex items-center justify-center bg-black">
              <img
                src={zoomPhoto.url}
                alt={zoomPhoto.title}
                className="max-h-[80vh] w-auto rounded-lg object-contain"
              />
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
