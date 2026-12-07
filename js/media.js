// Video links (YouTube, Vimeo, Google Drive) → embedded players, thumbnails and a cinema-style viewer.
// Films and self-tapes are never uploaded to PROJECT — they play from where they're hosted, so it stays free.
import { h, icon } from "./ui.js";

export function parseVideo(url) {
  url = String(url || "").trim();
  if (!url) return null;
  let m;
  if ((m = url.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/i)))
    return { provider: "youtube", id: m[1], url, thumb: `https://i.ytimg.com/vi/${m[1]}/hqdefault.jpg`,
      embed: `https://www.youtube-nocookie.com/embed/${m[1]}?rel=0&modestbranding=1&playsinline=1` };
  if ((m = url.match(/vimeo\.com\/(?:video\/|channels\/[\w-]+\/)?(\d+)(?:\/([\da-f]{6,}))?/i))) {
    const hash = m[2] || (url.match(/[?&]h=([\da-f]+)/i) || [])[1] || "";
    return { provider: "vimeo", id: m[1], hash, url, thumb: null,
      embed: `https://player.vimeo.com/video/${m[1]}?${hash ? `h=${hash}&` : ""}title=0&byline=0&portrait=0&dnt=1` };
  }
  if ((m = url.match(/drive\.google\.com\/(?:file\/d\/|open\?id=)([\w-]{10,})/i)))
    return { provider: "drive", id: m[1], url, thumb: null, embed: `https://drive.google.com/file/d/${m[1]}/preview` };
  return null;
}
export const VIDEO_HINT = "YouTube, Vimeo or Google Drive link. Unlisted works too.";
export const providerName = (v) => ({ youtube: "YouTube", vimeo: "Vimeo", drive: "Google Drive" }[v?.provider] || "Video");

/** Vimeo thumbnails need one quick lookup. */
export async function vimeoThumb(v) {
  try {
    const r = await fetch(`https://vimeo.com/api/oembed.json?width=1280&url=${encodeURIComponent(v.url)}`);
    return (await r.json()).thumbnail_url || null;
  } catch { return null; }
}
export async function thumbFor(v) {
  if (!v) return null;
  if (v.thumb) return v.thumb;
  if (v.provider === "vimeo") return vimeoThumb(v);
  return null;
}

export function player(v, { autoplay = false } = {}) {
  const src = v.embed + (autoplay && v.provider !== "drive" ? "&autoplay=1" : "");
  return h("div", { class: "vplayer" }, h("iframe", {
    src, title: "Video player", allowfullscreen: "", referrerpolicy: "strict-origin-when-cross-origin",
    allow: "autoplay; fullscreen; picture-in-picture; encrypted-media",
  }));
}

/** A 16:9 thumbnail with a play button. */
export function videoThumb(v, { thumb = null, onPlay, label } = {}) {
  const img = h("img", { alt: "", loading: "lazy" });
  const el = h("button", { type: "button", class: "vthumb", onclick: onPlay }, img,
    h("span", { class: "vthumb-play" }, icon("play")), label ? h("span", { class: "vthumb-label" }, label) : null);
  img.onerror = () => el.classList.remove("has-img");
  const set = (src) => { if (src) { img.src = src; el.classList.add("has-img"); } };
  set(thumb || v?.thumb);
  if (!thumb && !v?.thumb && v?.provider === "vimeo") vimeoThumb(v).then(set);
  return el;
}

/** Lights down, film up. Optional `side` panel (e.g. the actor's headshots) and `actions`. */
export function cinema(v, { title = "", sub = "", side = null, actions = null } = {}) {
  const close = () => { ov.classList.add("out"); document.removeEventListener("keydown", onKey); setTimeout(() => ov.remove(), 350); };
  const onKey = (e) => { if (e.key === "Escape") close(); };
  const ov = h("div", { class: `cinema ${side ? "with-side" : ""}`, role: "dialog", "aria-label": title || "Video" },
    h("button", { class: "cinema-x", "aria-label": "Close", onclick: close }, icon("x")),
    h("div", { class: "cinema-stage" },
      h("div", { class: "cinema-main" },
        player(v, { autoplay: true }),
        (title || sub || actions) ? h("div", { class: "cinema-cap" },
          h("div", {}, title ? h("b", {}, title) : null, sub ? h("small", {}, sub) : null),
          actions ? h("div", { class: "cinema-actions" }, actions) : null) : null),
      side ? h("aside", { class: "cinema-side" }, side) : null));
  ov.addEventListener("click", (e) => { if (e.target === ov || e.target.classList.contains("cinema-stage")) close(); });
  document.addEventListener("keydown", onKey);
  document.body.append(ov);
  return { close };
}
