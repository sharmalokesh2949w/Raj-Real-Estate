// Article HTML: an allow-list for what the editor may store, and a reader for older plain-text articles.
const TAGS = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6", "strong", "b", "em", "i", "u", "s", "strike", "del", "ul", "ol", "li", "blockquote", "table", "thead", "tbody", "tr", "th", "td", "hr", "br", "a", "img", "figure", "figcaption", "div", "span"]);
const DROP = new Set(["script", "style", "iframe", "object", "embed", "svg", "math", "form", "input", "button", "select", "textarea", "template", "noscript", "link", "meta", "base", "title"]);
const CLASSES = new Set(["cta-link", "gal2", "yt", "ta-center", "ta-right"]);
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
                    (["td", "th"].includes(tag) && name === "colspan" && /^\d{1,2}$/.test(value)) || (name === "class" && value.split(/\s+/).every(x => CLASSES.has(x))) ||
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
    const blocks = value.split(/\r?\n\s*\r?\n/).map(x => x.trim()).filter(Boolean), short = b => b && !b.includes("\n") && b.length < 90 && !/[.,;:!?]$/.test(b) && !/^\d+[.)]\s/.test(b);
    // Short lines that follow "Consider:" are a list, even with a blank line between them.
    for (let i = 1; i < blocks.length; i += 1) if (/:$/.test(blocks[i - 1]) && short(blocks[i]) && short(blocks[i + 1])) { let n = i; while (short(blocks[n])) n += 1; blocks.splice(i, n - i, blocks.slice(i, n).map(x => `- ${x.replace(/^[-•*]\s+/, "")}`).join("\n")); }
    return blocks.map(block => {
        const lines = block.split(/\r?\n/).map(x => x.trim());
        if (lines.length > 1 && lines.every(x => /^([-•*]|\d+[.)])\s/.test(x))) return `<ul>${lines.map(x => `<li>${esc(x.replace(/^([-•*]|\d+[.)])\s+/, ""))}</li>`).join("")}</ul>`;
        if (lines.length === 1 && block.length < 90 && !/[.,;:!]$/.test(block)) return `<h2>${esc(block)}</h2>`;
        return `<p>${lines.map(esc).join("<br>")}</p>`;
    }).join("\n");
}

/* ---------- the custom code section ---------- */
const VOID = new Set(["area", "br", "col", "hr", "img", "source", "track", "wbr"]);
const CODE_TAGS = new Set([...TAGS, "section", "article", "header", "footer", "aside", "nav", "main", "dl", "dt", "dd", "small", "sup", "sub", "mark", "code", "pre", "kbd", "abbr", "time", "picture", "source", "col", "colgroup", "caption", "tfoot", "details", "summary", "video", "audio", "canvas", "wbr", "address", "button", "label", "input", "select", "option", "textarea", "progress", "meter", "output", "fieldset", "legend"]);
const CODE_ATTR = /^(class|id|title|lang|dir|role|tabindex|hidden|open|alt|width|height|colspan|rowspan|scope|span|start|reversed|datetime|controls|loop|muted|playsinline|preload|type|name|value|min|max|step|placeholder|checked|selected|disabled|readonly|rows|cols|for|loading|aria-[a-z]+|data-[a-z0-9-]+)$/;
const lineOf = (text, at) => text.slice(0, at).split("\n").length;
// Finds what would break the page: tags that are not allowed, never closed, or closed in the wrong order.
export function checkMarkup(html) {
    const problems = [], open = [], text = String(html || "").replace(/<!--[\s\S]*?-->/g, x => x.replace(/[^\n]/g, " "));
    for (const m of text.matchAll(/<(\/?)([a-z][a-z0-9-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)(>?)/gi)) {
        const tag = m[2].toLowerCase(), line = lineOf(text, m.index);
        if (!m[4]) { problems.push(`HTML line ${line}: <${tag} is missing its closing bracket or a quote mark.`); break; }
        if (!CODE_TAGS.has(tag)) { problems.push(`HTML line ${line}: <${tag}> is not allowed here.${tag === "script" ? " Put scripts in the JavaScript box." : tag === "style" ? " Put styles in the CSS box." : ""}`); continue; }
        if (/\son[a-z]+\s*=/i.test(m[3])) problems.push(`HTML line ${line}: attributes such as onclick are not allowed. Use the JavaScript box.`);
        if (/(?:javascript|vbscript):/i.test(m[3])) problems.push(`HTML line ${line}: links cannot start with javascript:`);
        if (VOID.has(tag) || (/\/\s*$/.test(m[3]) && tag === "input") || tag === "input") continue;
        if (!m[1]) open.push([tag, line]);
        else if (open.at(-1)?.[0] === tag) open.pop();
        else if (open.some(x => x[0] === tag)) { const [t, l] = open.at(-1); problems.push(`HTML line ${line}: </${tag}> closes before <${t}> from line ${l} is closed.`); while (open.pop()[0] !== tag); }
        else problems.push(`HTML line ${line}: </${tag}> has no opening tag.`);
    }
    for (const [tag, line] of open) problems.push(`HTML line ${line}: <${tag}> is never closed.`);
    return problems.slice(0, 8);
}
export function checkCss(css) {
    const problems = [], text = String(css || "").replace(/\/\*[\s\S]*?\*\//g, x => x.replace(/[^\n]/g, " ")); let depth = 0, line = 1, bad = 0;
    if (/<\/?[a-z!]/i.test(text)) problems.push("CSS: remove HTML tags from the CSS box.");
    if (/@import/i.test(text)) problems.push("CSS: @import is not allowed.");
    if (/expression\s*\(|javascript:|-moz-binding|behavior\s*:/i.test(text)) problems.push("CSS: scripts are not allowed in styles.");
    if (/url\(\s*["']?(?!https:\/\/|\/(?:images|media|uploads)\/|data:image\/(?:png|jpeg|webp|gif)|#)/i.test(text)) problems.push("CSS: pictures must come from the media library or an https:// address.");
    for (const c of text) { if (c === "\n") line += 1; if (c === "{") { depth += 1; bad = line; } if (c === "}") { depth -= 1; if (depth < 0) { problems.push(`CSS line ${line}: there is one } too many.`); break; } } }
    if (depth > 0) problems.push(`CSS line ${bad}: a { is never closed.`);
    return problems;
}
export function checkScript(js) {
    const problems = [], text = String(js || "");
    if (/<\/?script/i.test(text)) problems.push("JavaScript: leave out the <script> tags.");
    if (/<!--/.test(text)) problems.push("JavaScript: remove <!-- from the script.");
    if (/\bdocument\s*\.\s*cookie|\/api\/|\/admin\b|\blocalStorage\b|\bsessionStorage\b/.test(text)) problems.push("JavaScript: cookies, browser storage, the CMS and its data cannot be used here. The script runs on its own, closed off from the website.");
    return problems;
}
export async function cleanCode(html) {
    const rewriter = new HTMLRewriter().on("*", {
        element(el) {
            const tag = el.tagName.toLowerCase();
            if (!CODE_TAGS.has(tag)) { el.remove(); return; }
            for (const [name, value] of [...el.attributes]) {
                const ok = CODE_ATTR.test(name) || (tag === "a" && name === "href" && /^(https?:\/\/|mailto:|tel:|\/(?!\/)|#)/i.test(value)) || (["img", "source", "video", "audio"].includes(tag) && ["src", "poster"].includes(name) && /^(https:\/\/|\/(images|media|uploads)\/)/.test(value));
                if (!ok) el.removeAttribute(name);
            }
        },
        comments(c) { c.remove(); }
    });
    return (await rewriter.transform(new Response(html, { headers: { "Content-Type": "text/html" } })).text()).trim();
}
