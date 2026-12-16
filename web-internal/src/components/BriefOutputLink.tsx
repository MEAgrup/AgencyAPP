/**
 * Link hasil pengerjaan Brief-as-task (keputusan 2026-12-16-link-hasil-brief-task,
 * Meryntan — Lead AI Optimizer, 15 Des 2026).
 *
 * - `BriefOutputLinkField`: input URL di samping tombol Submit saat Brief
 *   `[In Progress]`. Wajib untuk divisi di `BRIEF_OUTPUT_LINK_REQUIRED_DIVISIONS`
 *   (server tetap penegak akhirnya: `[link output wajib diisi sebelum submit]`),
 *   wajib untuk semua divisi eksekusi (keputusan 16 Des 2026).
 * - `BriefOutputLinkView`: "Lihat Hasil" — cermin tampilan `asset.output_link`.
 */
import { briefOutputLinkRequired } from '@/lib/brief';
import { isHttpUrl } from '@/lib/url';

export const LABEL_BRIEF_OUTPUT_LINK = 'Link hasil pengerjaan';

export function BriefOutputLinkField({
  division,
  value,
  onChange,
  disabled = false,
}: {
  division: string;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  const required = briefOutputLinkRequired(division);
  return (
    <div className="formRow" style={{ marginBottom: 10 }}>
      <label htmlFor="brief-output-link">
        {LABEL_BRIEF_OUTPUT_LINK}
        {required ? ' (wajib)' : ' (opsional)'}
      </label>
      <input
        id="brief-output-link"
        name="output_link"
        type="url"
        inputMode="url"
        placeholder="https://drive.google.com/..."
        required={required}
        disabled={disabled}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

/** Hanya http(s) yang dijadikan tautan (cegah `javascript:`); selainnya tampil sebagai teks. */
export function BriefOutputLinkView({ link }: { link: string | null | undefined }) {
  if (!link) return <>—</>;
  if (!isHttpUrl(link)) return <span title="Bukan link — tidak bisa diklik">{link}</span>;
  return (
    <a href={link} target="_blank" rel="noreferrer">Lihat Hasil</a>
  );
}
