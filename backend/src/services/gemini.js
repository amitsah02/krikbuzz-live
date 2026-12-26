import { AiError, BlockedPrompt, parseReply, postJson } from "./providerHttp.js";

// Gemini refused the message itself because of its content. OTHER gives no clear reason, so it is not a rejection.
const contentBlocks = ["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST"];

export async function gemini(config, instruction, data, schema) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${config.model}:generateContent`;
    const { result } = await postJson(config, url, { "x-goog-api-key": config.key }, {
        systemInstruction: { parts: [{ text: instruction }] },
        contents: [{ role: "user", parts: [{ text: JSON.stringify(data) }] }],
        generationConfig: { responseMimeType: "application/json", responseJsonSchema: schema }
    });
    if (contentBlocks.includes(result.promptFeedback?.blockReason)) throw new BlockedPrompt();
    const candidate = result.candidates?.[0];
    const parts = candidate?.content?.parts?.filter(part => !part.thought);
    if (result.promptFeedback?.blockReason || result.candidates?.length !== 1 ||
        candidate?.finishReason !== "STOP" || parts?.length !== 1 || typeof parts[0].text !== "string") {
        throw new AiError(candidate?.finishReason === "MAX_TOKENS" ? "reply was cut off" : "incomplete reply");
    }
    return { value: parseReply(parts[0].text), tokens: result.usageMetadata?.totalTokenCount };
}
