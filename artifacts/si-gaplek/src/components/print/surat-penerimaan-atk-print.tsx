import { QRCodeSVG } from "qrcode.react";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { formatNumber } from "@/lib/utils";
import { formatQuantities } from "@/lib/atk-report";

export interface SuratPenerimaanAtkItem {
  itemCode?: string;
  itemName: string;
  unit?: string;
  quantity: number;
}

export interface SuratPenerimaanAtkData {
  referenceNo: string;
  createdAt: string;
  receiverName?: string | null; // cabang / bidang
  receiverKind?: string | null; // "Cabang" | "Bidang"
  recipientName?: string | null;
  createdByName?: string | null;
  notes?: string | null;
  items: SuratPenerimaanAtkItem[];
}

interface Props {
  open: boolean;
  onClose: () => void;
  data: SuratPenerimaanAtkData | null;
}

export function SuratPenerimaanAtkPrintModal({ open, onClose, data }: Props) {
  if (!data) return null;

  const formattedDate = data.createdAt
    ? new Date(data.createdAt).toLocaleDateString("id-ID", {
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "Asia/Makassar",
      })
    : "-";

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="atk-print max-w-4xl max-h-[92dvh] overflow-hidden flex flex-col gap-0 p-0 border-0 bg-card shadow-2xl">
        <style>{`
          @page { size: A4; margin: 18mm 16mm; }
          @media print {
            html, body, body[data-scroll-locked] {
              height: auto !important; overflow: visible !important; margin: 0 !important;
              padding: 0 !important; background: white !important; color-scheme: light;
            }
            body > :not(.atk-print), .atk-print > button { display: none !important; }
            body .atk-print, .atk-print .atk-sheet, .atk-print .atk-paper {
              position: static !important; display: block; transform: none; translate: none;
              box-shadow: none; width: 100%; min-width: 0; max-width: none; height: auto;
              max-height: none; overflow: visible; padding: 0; border-radius: 0; background: white;
              print-color-adjust: exact; animation: none !important;
            }
            .atk-print thead { display: table-header-group; }
            .atk-print tfoot { display: table-row-group; }
            .atk-print tr, .atk-print .signatures { break-inside: avoid; }
          }
        `}</style>
        <div className="flex items-center justify-between gap-2 px-4 sm:px-6 pr-14 sm:pr-16 py-3 bg-card border-b border-border/80 print:hidden">
          <div className="flex items-center gap-2">
            <DialogTitle className="text-sm font-semibold">Surat Penerimaan ATK</DialogTitle>
            <DialogDescription className="hidden sm:block text-xs font-mono px-2 py-0.5 rounded bg-muted text-muted-foreground">
              {data.referenceNo}
            </DialogDescription>
          </div>
          <div className="flex items-center gap-2">
            <Button
              onClick={() => window.print()}
              size="sm"
              className="gap-1.5 shadow-xs text-xs font-medium"
            >
              <Printer className="w-4 h-4" /> Cetak (A4)
            </Button>
          </div>
        </div>

        <div className="atk-sheet overflow-auto p-4 sm:p-6 bg-muted dark:bg-zinc-950/60">
          <div className="atk-paper mx-auto w-full min-w-[700px] max-w-[800px] bg-white text-zinc-900 p-10 shadow-md font-sans [overflow-wrap:anywhere]">
            {/* Kop Surat */}
            <div className="flex items-center justify-between border-b-4 border-double border-zinc-900 pb-3 mb-7">
              <div className="flex items-center gap-3.5">
                <img src="/logo-perumdam.png" alt="Logo Perumdam" className="h-16 w-auto object-contain shrink-0" />
                <div>
                  <h1 className="text-lg sm:text-xl font-black tracking-tight text-zinc-900 uppercase leading-none">
                    PERUMDAM TIRTA ARDHIA RINJANI
                  </h1>
                  <p className="text-xs font-semibold text-zinc-700 uppercase tracking-wide mt-0.5">
                    KABUPATEN LOMBOK TENGAH
                  </p>
                  <p className="text-[11px] text-zinc-500 mt-1 leading-tight">
                    Bidang Gudang • Jl. Jend. A Yani No 11, Telp: 0821-1400-5005
                  </p>
                </div>
              </div>
              <div className="shrink-0 ml-2">
                <QRCodeSVG value={data.referenceNo} title={data.referenceNo} marginSize={4} size={90} level="H" bgColor="#ffffff" fgColor="#000000" />
              </div>
            </div>

            <div className="text-center my-7">
              <h2 className="text-base font-extrabold uppercase tracking-wider text-zinc-900 underline underline-offset-4 decoration-zinc-800">
                SURAT PENERIMAAN ALAT TULIS KANTOR (ATK)
              </h2>
              <p className="text-[13px] font-medium text-zinc-700 mt-1.5">Nomor: {data.referenceNo}</p>
            </div>

            <div className="grid grid-cols-2 gap-4 text-[13px] leading-5 mb-6 [&_.flex>span:first-child]:shrink-0">
              <div className="space-y-1.5">
                <div className="flex">
                  <span className="w-32 text-zinc-500 font-medium">{data.receiverKind || "Penerima"}:</span>
                  <span className="font-bold text-zinc-900">{data.receiverName || "-"}</span>
                </div>
                <div className="flex">
                  <span className="w-32 text-zinc-500 font-medium">Nama Penerima:</span>
                  <span className="font-semibold text-zinc-900">{data.recipientName || "-"}</span>
                </div>
              </div>
              <div className="space-y-1.5">
                <div className="flex">
                  <span className="w-36 text-zinc-500 font-medium">Tanggal Serah Terima:</span>
                  <span className="font-semibold text-zinc-900">{formattedDate}</span>
                </div>
                <div className="flex">
                  <span className="w-36 text-zinc-500 font-medium">Admin Gudang:</span>
                  <span className="font-medium text-zinc-800">{data.createdByName || "-"}</span>
                </div>
              </div>
            </div>

            <div className="mb-6">
              <table className="w-full border-collapse text-xs border border-zinc-300">
                <thead>
                  <tr className="bg-zinc-100 text-zinc-800 border-b border-zinc-300">
                    <th className="py-2 px-2.5 text-center font-bold border-r border-zinc-300 w-10">NO</th>
                    <th className="py-2 px-3 text-left font-bold border-r border-zinc-300 w-28">KODE</th>
                    <th className="py-2 px-3 text-left font-bold border-r border-zinc-300">NAMA ATK</th>
                    <th className="py-2 px-3 text-center font-bold border-r border-zinc-300 w-20">JUMLAH</th>
                    <th className="py-2 px-3 text-center font-bold w-20">SATUAN</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((item, index) => (
                    <tr key={index} className="border-b border-zinc-200">
                      <td className="py-2 px-2.5 text-center border-r border-zinc-300 font-mono text-zinc-600">{index + 1}</td>
                      <td className="py-2 px-3 font-mono text-zinc-700 border-r border-zinc-300">{item.itemCode || "-"}</td>
                      <td className="py-2 px-3 font-semibold text-zinc-900 border-r border-zinc-300">{item.itemName}</td>
                      <td className="py-2 px-3 text-center font-bold text-zinc-900 border-r border-zinc-300 text-sm">
                        {formatNumber(item.quantity)}
                      </td>
                      <td className="py-2 px-3 text-center text-zinc-700">{item.unit || "pcs"}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-zinc-50 font-bold border-t border-zinc-300 text-zinc-900">
                    <td colSpan={2} className="py-2 px-3 border-r border-zinc-300">{data.items.length} jenis ATK</td>
                    <td colSpan={3} className="py-2 px-3 text-right">Total: {formatQuantities(data.items)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {data.notes && <p className="mb-4 text-[13px] whitespace-pre-wrap"><strong>Catatan:</strong> {data.notes}</p>}
            <div className="signatures">
              <p className="text-[13px] leading-5 text-zinc-800 mb-9">
                Dengan menandatangani surat ini, penerima menyatakan telah menerima alat tulis kantor dalam kondisi baik dan sesuai dengan rincian di atas.
              </p>
              <div className="grid grid-cols-2 gap-12 px-8 text-center text-[13px] leading-5">
                {[
                  { role: "Penerima", name: data.recipientName },
                  { role: "Admin Gudang", name: data.createdByName },
                ].map(({ role, name }) => (
                  <div key={role}>
                    <p className="font-semibold text-zinc-800 mb-24">{role}</p>
                    <div className="border-t border-zinc-800 mx-4 pt-1 font-bold text-zinc-900">
                      {name || "Nama dan tanda tangan"}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
