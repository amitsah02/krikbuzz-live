import { AiError, parseReply, postJson } from "./providerHttp.js";

export async function groq(config, instruction, data, schema) {
    const strict = /^openai\/gpt-oss-(20b|120b)$/.test(config.model);
    const { result, headers } = await postJson(config, "https://api.groq.com/openai/v1/chat/completions",
        { Authorization: "Bearer " + config.key }, {
            model: config.model,
            messages: [
                { role: "system", content: strict ? instruction : instruction + "\nReturn JSON matching " + JSON.stringify(schema) },
                { role: "user", content: JSON.stringify(data) }
            ],
            // Commentary should not repeat itself. Moderation and questions need the same answer every time.
            temperature: config.task === "commentary" ? 0.7 : 0,
            max_completion_tokens: config.task === "commentary" ? 2048 : 512,
            ...(strict ? { reasoning_effort: "low", include_reasoning: false } : {}),
            response_format: strict
                ? { type: "json_schema", json_schema: { name: config.task, strict: true, schema } }
                : { type: "json_object" }
        });
    const choice = result?.choices?.[0];
    if (result?.choices?.length !== 1 || choice?.finish_reason !== "stop" ||
        choice.message?.refusal || typeof choice.message?.content !== "string") {
        throw new AiError(choice?.finish_reason === "length" ? "reply was cut off" : "incomplete reply");
    }
    return { value: parseReply(choice.message.content), tokens: result.usage?.total_tokens, headers };
}
