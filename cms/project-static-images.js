function attribute(tag, name) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const match = tag.match(new RegExp(`\\b${escaped}\\s*=\\s*(["'])(.*?)\\1`, "i"));
    return match ? match[2]
        .replace(/&amp;/gi, "&")
        .replace(/&quot;/gi, '"')
        .replace(/&#39;|&apos;/gi, "'")
        .replace(/&lt;/gi, "<")
        .replace(/&gt;/gi, ">") : "";
}

function parseProjectStaticImages(source, slug) {
    const galleryImages = [...source.matchAll(/<img\b[^>]*src=(["'])(.*?)\1[^>]*>/gi)]
        .map(match => match[2])
        .filter(image => image.includes("../images/") && !/\/map\./i.test(image))
        .map(image => image.replace(/^\.\.\//, "/"));
    const layoutTag = [...source.matchAll(/<img\b[^>]*>/gi)]
        .map(match => match[0])
        .find(tag => /alt=(["'])Layout Map\1/i.test(tag));
    let layoutImage = layoutTag
        ? attribute(layoutTag, "src").replace(/^\.\.\//, "/")
        : "";

    if (!layoutImage && slug === "riyasatsankalpvilla") {
        layoutImage = "/images/sankalp/map.png";
    }

    return {
        galleryImages,
        layoutImage,
        mapImage: layoutImage
    };
}

module.exports = { parseProjectStaticImages };
