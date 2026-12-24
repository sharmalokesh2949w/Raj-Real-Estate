// Article HTML: an allow-list for what the editor may store, and a reader for older plain-text articles.
const TAGS = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6", "strong", "b", "em", "i", "u", "ul", "ol", "li", "blockquote", "table", "thead", "tbody", "tr", "th", "td", "hr", "br", "a", "img", "figure", "figcaption", "div", "span"]);
const DROP = new Set(["script", "style", "iframe", "object", "embed", "svg", "math", "form", "input", "button", "select", "textarea", "template", "noscript", "link", "meta", "base", "title"]);
const CLASSES = new Set(["cta-link", "gal2", "yt"]);
export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export async function cleanHtml(html) {
    const rewriter = new HTMLRewriter().on("*", {
        element(el) {
            const tag = el.tagName.toLowerCase();
            if (DROP.has(tag)) { el.remove(); return; }
            if (!TAGS.has(tag)) { el.removeAndKeepContent(); return; }
            for (const [name, value] of [...el.attributes]) {
                const ok = (tag === "a" && name === "href" && /^(https?:\/\/|mailto:|tel:|\/(?!\/)|#|cms:(project|post|page):[0-9a-f]+$)/i.test(value)) ||
                    (tag === "img" && name === "src" && /^\/(images|media|uploads)\/[\w./-]+$/.test(value)) || (tag === "img" && name === "alt") ||
                    (["td", "th"].includes(tag) && name === "colspan" && /^\d{1,2}$/.test(value)) || (name === "class" && CLASSES.has(value)) ||
                    (tag === "div" && name === "data-yt" && /^[\w-]{11}$/.test(value));
                if (!ok) el.removeAttribute(name);
            }
            if (tag === "img" && !el.getAttribute("src")) el.remove();
        },
        comments(c) { c.remove(); }
    });
    return (await rewriter.transform(new Response(html, { headers: { "Content-Type": "text/html" } })).text()).trim();
}
export function contentHtml(content) {
    const value = String(content || "");
    if (/^\s*<(p|h[1-6]|ul|ol|div|figure|blockquote|table|hr|img)\b/i.test(value)) return value;
    // Older articles are plain text with a blank line between paragraphs.
    return value.split(/\r?\n\s*\r?\n/).map(x => x.trim()).filter(Boolean).map(block => {
        const lines = block.split(/\r?\n/).map(x => x.trim());
        if (lines.length > 1 && lines.every(x => /^([-•*]|\d+[.)])\s/.test(x))) return `<ul>${lines.map(x => `<li>${esc(x.replace(/^([-•*]|\d+[.)])\s+/, ""))}</li>`).join("")}</ul>`;
        if (lines.length === 1 && block.length < 90 && !/[.,;:!]$/.test(block)) return `<h2>${esc(block)}</h2>`;
        return `<p>${lines.map(esc).join("<br>")}</p>`;
    }).join("\n");
}
