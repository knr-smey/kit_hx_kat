// Downloads Remotion's headless Chrome ahead of time (used in the Docker build)
// so the first render doesn't stall on a download.
import { ensureBrowser } from "@remotion/renderer";
await ensureBrowser();
console.log("Remotion browser ready.");
