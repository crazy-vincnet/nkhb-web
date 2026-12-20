/**
 * Drag-and-drop for every file input in the admin, without touching each form.
 *
 * Dropping a file near an <input type="file"> (the nearest ancestor, within a few levels,
 * that holds exactly one file input) puts the file into that input and fires `change`,
 * so the input's existing onChange handler runs exactly as if the file had been picked.
 * Rich editors (GrapesJS, contenteditable) are left alone: they handle drops themselves.
 */

const MAX_DEPTH = 6;
const ACTIVE = 'data-drop-active';
const EDITOR = '[contenteditable="true"], .gjs-editor, .gjs-frame';

function findInput(target: EventTarget | null): { zone: HTMLElement; input: HTMLInputElement } | null {
    let el = target instanceof Element ? target : null;
    for (let depth = 0; el && depth < MAX_DEPTH; depth++, el = el.parentElement) {
        const inputs = el.querySelectorAll<HTMLInputElement>('input[type="file"]:not([disabled])');
        if (inputs.length === 1) return { zone: el as HTMLElement, input: inputs[0] };
        if (inputs.length > 1) return null; // ambiguous: several upload fields in this area
    }
    return null;
}

// "audio/*, .mp3" style accept check.
function accepts(input: HTMLInputElement, file: File): boolean {
    const rules = input.accept.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
    if (!rules.length) return true;
    const type = file.type.toLowerCase();
    const name = file.name.toLowerCase();
    return rules.some(r => r.startsWith('.') ? name.endsWith(r) : r.endsWith('/*') ? type.startsWith(r.slice(0, -1)) : type === r);
}

let active: HTMLElement | null = null;
const setActive = (zone: HTMLElement | null) => {
    if (active === zone) return;
    active?.removeAttribute(ACTIVE);
    active = zone;
    active?.setAttribute(ACTIVE, '');
};

const isFileDrag = (e: DragEvent) =>
    !!e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files')
    && !(e.target instanceof Element && e.target.closest(EDITOR));

function onDragOver(e: DragEvent) {
    if (!isFileDrag(e)) return;
    e.preventDefault(); // also stops the browser from opening a file dropped elsewhere
    const hit = findInput(e.target);
    e.dataTransfer!.dropEffect = hit ? 'copy' : 'none';
    setActive(hit?.zone ?? null);
}

function onDrop(e: DragEvent) {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    setActive(null);
    const hit = findInput(e.target);
    const dropped = Array.from(e.dataTransfer?.files ?? []);
    if (!hit || !dropped.length) return;
    // A `multiple` input takes every matching file; a single input takes the first one.
    const files = (hit.input.multiple ? dropped : dropped.slice(0, 1)).filter(f => accepts(hit.input, f));
    const rejected = (hit.input.multiple ? dropped : dropped.slice(0, 1)).filter(f => !files.includes(f));
    if (rejected.length) alert(`이 칸에는 올릴 수 없는 파일 형식입니다: ${rejected.map(f => f.name).join(', ')}`);
    if (!files.length) return;
    const dt = new DataTransfer();
    files.forEach(f => dt.items.add(f));
    hit.input.files = dt.files;
    hit.input.dispatchEvent(new Event('change', { bubbles: true }));
}

const onLeave = (e: DragEvent) => { if (!e.relatedTarget) setActive(null); };

/** Installs the handlers on the window; returns a cleanup function. */
export function installFileDrop(): () => void {
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    window.addEventListener('dragleave', onLeave);
    return () => {
        window.removeEventListener('dragover', onDragOver);
        window.removeEventListener('drop', onDrop);
        window.removeEventListener('dragleave', onLeave);
        setActive(null);
    };
}
