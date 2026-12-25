"""Records the width and height of the website's own pictures. Run it from the project folder after adding a file to images/."""
import glob, json
from PIL import Image
sizes = {"/" + f: "%dx%d" % Image.open(f).size for f in sorted(glob.glob("images/**/*.webp", recursive=True)) if not f.endswith("-s.webp")}
head = "// Width and height of the website's own pictures, so the page keeps its shape while they load. Made by scripts/image-sizes.py\n"
open("functions/_shared/image-sizes.js", "w").write(head + "export const SIZES = " + json.dumps(sizes, separators=(",", ":")) + ";\n")
