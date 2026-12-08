import type { ResponseReport } from "../../core/report";
import { chatModels } from "./chat-tts-overlay";
import {
  checkGenerateContent,
  type ChatResponseLike,
  type GoogleFinishReason,
} from "./check";

/**
 * Post-generation report for a Gemini API `generateContent` response, priced
 * against the full Google chat catalog (generated models + hand supplements
 * such as `gemini-nano-banana-3` and `gemini-nano-banana-2.1`). Never throws.
 */
export function checkChat(response: ChatResponseLike): ResponseReport<GoogleFinishReason> {
  return checkGenerateContent(response, chatModels);
}

/**
 * Post-generation report for a Gemini **transcription** response.
 *
 * `checkChat` plus one fact that only makes sense on this surface: a
 * transcription that finishes cleanly and returns no text is a failed
 * transcription, not an empty answer.
 */
export function checkStt(response: ChatResponseLike): ResponseReport<GoogleFinishReason> {
  const report = checkChat(response);
  const finishReason = response.candidates?.[0]?.finishReason;
  const blockReason = response.promptFeedback?.blockReason;

  if (finishReason === "STOP" && blockReason === undefined && response.candidates !== undefined) {
    const parts = response.candidates[0]?.content?.parts ?? [];
    const transcript = parts.map((part) => part?.text ?? "").join("").trim();
    if (transcript === "") {
      report.warnings.push({
        severity: "warning",
        code: "invalid_shape",
        path: ["candidates", 0, "content", "parts"],
        message:
          "Generation finished normally (finishReason STOP) but no transcript text came back. " +
          "Check that the audio part actually carried audio, that its mimeType matches the bytes, and that the prompt asked for a transcription.",
        meta: { kind: "empty_transcript", finishReason },
      });
    }
  }

  return report;
}
