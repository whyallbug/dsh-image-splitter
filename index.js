/**
 * Host half of the image splitter bundle.
 *
 * The whole feature lives in the Web page: `client.js` intercepts image
 * intake (paste, drop, file picker) and splits oversized images before the
 * composer uploads them. Nothing has to run on the Host, but a bundle row is
 * what discovers and activates the Client module.
 */
export function apply() {}
