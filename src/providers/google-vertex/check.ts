import type { ResponseReport } from "../../core/report";
import {
  checkGenerateContent,
  type ChatResponseLike,
  type GoogleFinishReason,
} from "../google/check";
import { chatModels } from "./chat";

// Vertex serves the Gemini wire dialect verbatim, so the finish-reason
// vocabulary is unmodel/google's own alias — re-exported rather than
// re-declared, so the two cannot drift.
export type { ChatResponseLike, GoogleFinishReason };

/**
 * Post-generation report for a Vertex generateContent response. Never throws.
 *
 * The response wire shape (candidates/promptFeedback/usageMetadata) and billing
 * folding are dialect-identical to the Gemini API, so everything delegates to
 * `checkGenerateContent` priced against Vertex's own `chatModels` (generated
 * rows plus hand supplements such as `gemini-nano-banana-3`).
 */
export function checkChat(response: ChatResponseLike): ResponseReport<GoogleFinishReason> {
  return checkGenerateContent(response, chatModels);
}
