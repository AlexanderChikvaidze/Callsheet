// File attachments for chat (any file type).
// Free plan (no Firebase Storage): the file is split into ~700 KB pieces stored as Firestore docs.
// With Storage turned on (USE_STORAGE = true), it's uploaded to Storage instead.
import { db, doc, setDoc, getDocs, deleteDoc, collection, query, orderBy, serverTimestamp, uploadFile } from "./fb.js";
import { USE_STORAGE } from "./config.js";
import { h, icon, fail, toast } from "./ui.js";

export const MAX_FILE = USE_STORAGE ? 25 * 1024 * 1024 : 10 * 1024 * 1024;
const CHUNK = 700 * 1024;

export function fmtSize(n = 0) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}
export function extOf(name = "") {
  const m = /\.([a-z0-9]{1,5})$/i.exec(name);
  return m ? m[1].toUpperCase() : "FILE";
}
const toBase64 = (blob) => new Promise((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(String(r.result).split(",")[1] || "");
  r.onerror = rej;
  r.readAsDataURL(blob);
});

/** Uploads a file. Returns the attachment object to store on the message. */
export async function uploadAttachment(file, filesCol, uid, onProgress) {
  if (file.size > MAX_FILE) throw new Error(`Files can be up to ${fmtSize(MAX_FILE)}. For bigger files, share a Google Drive or Dropbox link.`);
  const meta = { name: file.name.slice(0, 120), size: file.size, type: file.type || "application/octet-stream" };
  if (USE_STORAGE) {
    const url = await uploadFile(`chat/${uid}/${Date.now()}-${meta.name.replace(/[^\w.\-]+/g, "_")}`, file, onProgress);
    return { ...meta, url };
  }
  const fRef = doc(filesCol);
  const chunks = Math.max(1, Math.ceil(file.size / CHUNK));
  await setDoc(fRef, { ...meta, chunks, ownerId: uid, createdAt: serverTimestamp() });
  for (let i = 0; i < chunks; i++) {
    const data = await toBase64(file.slice(i * CHUNK, (i + 1) * CHUNK));
    await setDoc(doc(collection(fRef, "chunks"), String(i).padStart(4, "0")), { i, data });
    onProgress?.((i + 1) / chunks);
  }
  return { ...meta, id: fRef.id, chunks };
}

/** Downloads an attachment and saves it to the device. */
export async function downloadAttachment(att, filesCol, onProgress) {
  if (att.url) { saveUrl(att.url, att.name); return; }
  const snap = await getDocs(query(collection(doc(filesCol, att.id), "chunks"), orderBy("i")));
  if (snap.empty) throw new Error("This file is no longer available.");
  const parts = [];
  for (const d of snap.docs) {
    const bin = atob(d.data().data);
    const bytes = new Uint8Array(bin.length);
    for (let j = 0; j < bin.length; j++) bytes[j] = bin.charCodeAt(j);
    parts.push(bytes);
    onProgress?.(parts.length / snap.size);
  }
  const url = URL.createObjectURL(new Blob(parts, { type: att.type }));
  saveUrl(url, att.name);
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
function saveUrl(url, name) {
  const a = h("a", { href: url, download: name, target: "_blank", rel: "noopener", style: { display: "none" } });
  document.body.append(a); a.click(); a.remove();
}

/** Removes the stored pieces when a message with a file is deleted. */
export async function deleteAttachment(att, filesCol) {
  if (!att?.id) return;
  try {
    const fRef = doc(filesCol, att.id);
    const snap = await getDocs(collection(fRef, "chunks"));
    await Promise.all(snap.docs.map((d) => deleteDoc(d.ref)));
    await deleteDoc(fRef);
  } catch (e) { console.warn("couldn't remove file pieces", e); }
}

/** The file card shown inside a message. */
export function fileCard(att, filesCol) {
  const label = h("span", { class: "fc-sub" }, `${fmtSize(att.size)} · Download`);
  const card = h("button", { class: "file-card", title: `Download ${att.name}`, onclick: async (e) => {
    e.stopPropagation();
    if (card.classList.contains("busy")) return;
    card.classList.add("busy");
    try {
      await downloadAttachment(att, filesCol, (p) => { label.textContent = `Downloading… ${Math.round(p * 100)}%`; });
      label.textContent = `${fmtSize(att.size)} · Downloaded`;
    } catch (er) { fail(er); label.textContent = `${fmtSize(att.size)} · Download`; }
    card.classList.remove("busy");
  } },
    h("span", { class: `fc-ext ${extClass(att)}` }, extOf(att.name)),
    h("span", { class: "fc-text" }, h("b", {}, att.name), label),
    icon("upload", "fc-dl"));
  return card;
}
function extClass(att) {
  const t = att.type || "";
  if (t.includes("pdf")) return "pdf";
  if (t.startsWith("video/")) return "video";
  if (t.startsWith("audio/")) return "audio";
  if (/zip|rar|7z|tar/.test(t) || /\.(zip|rar|7z)$/i.test(att.name)) return "zip";
  if (/sheet|excel|csv/.test(t) || /\.(xlsx?|csv|numbers)$/i.test(att.name)) return "sheet";
  if (/word|document|text/.test(t) || /\.(docx?|txt|rtf|pages|fdx|fountain)$/i.test(att.name)) return "doc";
  return "";
}
