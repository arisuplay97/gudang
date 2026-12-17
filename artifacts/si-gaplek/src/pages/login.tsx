import { useState } from "react";
import { useLocation } from "wouter";
import { useAuth } from "@/lib/auth-context";
import { Loader2, AlertCircle, Eye, EyeOff } from "lucide-react";
import { LoginFluid } from "@/components/login-fluid";

export default function LoginPage() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const { login } = useAuth();
  const [, setLocation] = useLocation();
  // Fluida WebGL interaktif; jatuh ke latar CSS bila tidak didukung atau pengguna meminta animasi minimal.
  const [fluid, setFluid] = useState(
    () => typeof window !== "undefined" && !window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username || !password) return;
    setError("");
    setLoading(true);
    try {
      await login(username, password);
      setLocation("/");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Login gagal");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-stage">
      {fluid ? (
        <LoginFluid onUnsupported={() => setFluid(false)} />
      ) : (
        <div className="login-aurora" aria-hidden="true">
          <span className="login-blob login-blob-a" />
          <span className="login-blob login-blob-b" />
          <span className="login-blob login-blob-c" />
        </div>
      )}

      <main className="login-card">
        <div className="flex flex-col items-center text-center">
          <img
            src="/logo-perumdam.png"
            alt="Logo Perumdam Tirta Ardhia Rinjani"
            className="h-14 w-14 object-contain"
          />
          <h1 className="mt-4 text-[22px] font-semibold leading-tight tracking-[-0.02em] text-slate-950">
            Selamat datang kembali
          </h1>
          <p className="mt-1.5 text-[13px] leading-relaxed text-slate-500">
            Masukkan kredensial untuk mengakses akun Anda
          </p>
        </div>

        <form onSubmit={handleSubmit} className="mt-7 space-y-4" noValidate>
          {error && (
            <div role="alert" className="login-error">
              <AlertCircle className="mt-px h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label htmlFor="username" className="login-label">
              Username
            </label>
            <input
              id="username"
              className="login-input"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Masukkan username"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              autoFocus
              disabled={loading}
              required
            />
          </div>

          <div>
            <label htmlFor="password" className="login-label">
              Password
            </label>
            <div className="relative">
              <input
                id="password"
                type={showPassword ? "text" : "password"}
                className="login-input pr-11"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Masukkan password"
                autoComplete="current-password"
                disabled={loading}
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="login-eye"
                aria-label={showPassword ? "Sembunyikan password" : "Tampilkan password"}
                aria-pressed={showPassword}
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <button type="submit" className="login-submit" disabled={loading}>
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            {loading ? "Memproses…" : "Masuk"}
          </button>
        </form>

        <p className="mt-6 text-center text-[12.5px] leading-relaxed text-slate-500">
          Lupa password? Hubungi administrator sistem.
        </p>
      </main>

      <p className="login-footer">
        &copy; {new Date().getFullYear()} Perumdam Tirta Ardhia Rinjani · Kabupaten Lombok Tengah
      </p>
    </div>
  );
}
