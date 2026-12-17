import { streamText, type LanguageModel, type ModelMessage, type ToolCallRepairFunction, type ToolSet } from "ai";
import { withStallTimeout } from "./stallTimeout";

type StreamOptions = Parameters<typeof streamText<ToolSet>>[0];

export interface CallModelRequest {
  model: LanguageModel;
  messages: ModelMessage[];
  system?: string;
  tools?: ToolSet;
  activeTools?: string[];
  stopWhen?: StreamOptions["stopWhen"];
  prepareStep?: (step: { messages: ModelMessage[]; stepNumber: number }) => Promise<Record<string, unknown>> | Record<string, unknown>;
  onStepFinish?: (step: { response: { messages: ModelMessage[] }; usage?: { inputTokens?: number } }) => void;
  repairToolCall?: ToolCallRepairFunction<ToolSet>;
  transform?: StreamOptions["experimental_transform"];
  maxRetries?: number;
  maxOutputTokens?: number;
  providerOptions?: Record<string, Record<string, unknown>>;
  abortSignal?: AbortSignal;
  /** `chunkMs`: the longest the provider may go without sending before the step fails. Only the
   *  wait on the provider counts, never the step's tools (`withStallTimeout`). */
  timeout?: { chunkMs?: number };
}

export type CallModelResult = ReturnType<typeof streamText<ToolSet>>;

export type ModelCallOptions = Pick<CallModelRequest, "maxOutputTokens" | "providerOptions">;

export function callModel(request: CallModelRequest): CallModelResult {
  const { repairToolCall, transform, timeout, model, ...rest } = request;
  const chunkMs = timeout?.chunkMs;
  // The SDK's chunkMs is never passed on: its clock runs through tool calls and aborts them.
  const watched = chunkMs && typeof model === "object" && model.specificationVersion === "v3" ? withStallTimeout(model, chunkMs) : model;
  return streamText({
    ...rest,
    model: watched,
    allowSystemInMessages: true,
    experimental_repairToolCall: repairToolCall,
    experimental_transform: transform,
  } as unknown as StreamOptions);
}
