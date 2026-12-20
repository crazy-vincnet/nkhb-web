import { useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { fileNameOf } from '../lib/storage';

/**
 * Saves an uploaded file under its original name. R2 serves www.nkhb.org with CORS, so the
 * file is fetched as a blob and saved via <a download>; a cross-origin <a download> alone
 * would ignore the name. Falls back to opening the file in a new tab (e.g. on localhost).
 */
export async function downloadFile(url: string) {
    const name = fileNameOf(url);
    try {
        const res = await fetch(url.split('#')[0]);
        if (!res.ok) throw new Error(String(res.status));
        const href = URL.createObjectURL(await res.blob());
        const a = Object.assign(document.createElement('a'), { href, download: name });
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(href), 10_000);
    } catch {
        window.open(url, '_blank', 'noopener');
    }
}

/** Original file name of an uploaded file; click to download it. */
export const FileName = ({ url, prefix, className = '' }: { url?: string | null; prefix?: string; className?: string }) => {
    const [busy, setBusy] = useState(false);
    if (!url) return null;
    const name = fileNameOf(url);
    return (
        <button
            type="button"
            title={`${name} 다운로드`}
            disabled={busy}
            onClick={async e => { e.preventDefault(); e.stopPropagation(); setBusy(true); await downloadFile(url); setBusy(false); }}
            className={`inline-flex items-center gap-1 max-w-full min-w-0 hover:text-blue-600 hover:underline disabled:opacity-60 ${className}`}
        >
            {prefix && <span aria-hidden>{prefix}</span>}
            <span className="truncate">{name}</span>
            {busy ? <Loader2 className="w-3 h-3 shrink-0 animate-spin" /> : <Download className="w-3 h-3 shrink-0" />}
        </button>
    );
};
