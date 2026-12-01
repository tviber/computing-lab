/**
 * Feature barrel: what the app registry and the router are allowed to import.
 *
 * Keeping the surface this narrow means a route never reaches into `domain/` or
 * `lesson/` directly, so the pure modules stay swappable and the architecture
 * boundary test has one obvious door to check.
 */

export { ImageCodingLabPage } from "./ui/ImageCodingLabPage.tsx";
export { IMAGE_CODING_STAGES } from "./domain/stages.ts";
export type { CodingStageDef } from "./domain/stages.ts";
