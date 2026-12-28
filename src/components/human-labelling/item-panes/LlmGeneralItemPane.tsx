import {
  TEXT_FIELD_COLOR_CLASS,
  ToolCallCard,
  TurnVersionBubbles,
  normalizeToolCall,
} from "@/components/test-results/shared";
import { MessageContent } from "@/components/MessageFile";
import { hasTextOrFile, readTextField } from "@/lib/messageVersions";
import { ExpectedToolCalls } from "./ExpectedToolCalls";
import { agentToolCalls, isToolCallContent } from "@/lib/labellingItem";
import { Section } from "./shared";
import { JudgedTogetherNote, NO_TOOL_CALL } from "./ToolCallItemPane";

/**
 * Renders a general (non-conversational) "llm-general" evaluation item.
 *
 * The agent's calls are in `actual_tool_calls`, or in `tool_calls` when there is no reply.
 * `input` and `output` are a string or `{ content, label?, versions?, file? }`.
 * The calls are drawn the same way the run results screen draws them, and a
 * raw JSON dump is shown only when there is no input, output or call.
 */
export function LlmGeneralItemPane({
  payload,
}: {
  payload: Record<string, unknown>;
}) {
  const inputField = readTextField(payload.input);
  const outputField = readTextField(payload.output);
  const input = hasTextOrFile(inputField) ? inputField : null;
  const output = hasTextOrFile(outputField) ? outputField : null;
  const toolCalls = agentToolCalls(payload);

  if (!input && !output && toolCalls.length === 0) {
    return (
      <div className="space-y-2">
        <Section title="Item payload">
          <pre className="text-xs font-mono whitespace-pre-wrap break-words text-muted-foreground">
            {JSON.stringify(payload, null, 2)}
          </pre>
        </Section>
        <div className="pl-4">
          <ExpectedToolCalls payload={payload} />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Section
          title="Input"
          subtitle={inputField?.label}
          subtitleColor={TEXT_FIELD_COLOR_CLASS.input}
        >
          <MessageContent file={input?.file} text={input ? input.content : "—"} />
          <TurnVersionBubbles
            versions={inputField?.versions}
            side="assistant"
            pillColor={TEXT_FIELD_COLOR_CLASS.input}
          />
        </Section>
        <Section
          title="Output"
          subtitle={outputField?.label}
          subtitleColor={TEXT_FIELD_COLOR_CLASS.output}
        >
          {output && (
            <MessageContent file={output.file} text={output.content} />
          )}
          <TurnVersionBubbles
            versions={outputField?.versions}
            side="assistant"
            pillColor={TEXT_FIELD_COLOR_CLASS.output}
          />
          {toolCalls.length > 0 && (
            <div className={`space-y-3 ${output ? "mt-3" : ""}`}>
              {toolCalls.map((toolCall, index) => {
                const {
                  toolName,
                  args,
                  output: toolOutput,
                } = normalizeToolCall(toolCall);
                return (
                  <ToolCallCard
                    key={index}
                    toolName={toolName}
                    args={args}
                    output={toolOutput}
                  />
                );
              })}
            </div>
          )}
          {!output && toolCalls.length === 0 && (
            <p className="text-sm text-muted-foreground">
              {isToolCallContent(payload) ? NO_TOOL_CALL : "—"}
            </p>
          )}
        </Section>
      </div>
      {output && toolCalls.length > 0 && <JudgedTogetherNote />}
      <div className="pl-4">
        <ExpectedToolCalls payload={payload} />
      </div>
    </div>
  );
}
