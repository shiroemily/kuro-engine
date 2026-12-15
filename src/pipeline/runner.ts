// Pipeline runner — executes a sequence of tools, piping context forward

import type { ToolResult, PipelineResult, PipelineDefinition } from '../types/index.js';

export type ToolExecutor = (toolName: string, input: Record<string, any>) => Promise<ToolResult>;

export class PipelineRunner {
  private executor: ToolExecutor;

  constructor(executor: ToolExecutor) {
    this.executor = executor;
  }

  async run(
    pipeline: PipelineDefinition,
    initialContext: Record<string, any> = {}
  ): Promise<PipelineResult> {
    const outputs: Record<string, ToolResult> = {};
    const context = { ...initialContext };
    let totalIn = 0;
    let totalOut = 0;
    let totalCost = 0;

    for (const step of pipeline.steps) {
      // Build input from context using inputMapping
      const input: Record<string, any> = {};
      for (const [param, contextKey] of Object.entries(step.inputMapping)) {
        if (contextKey in context) {
          input[param] = context[contextKey];
        }
      }

      const result = await this.executor(step.toolName, input);
      outputs[step.toolName] = result;

      // Merge result into context
      if (result.output) {
        if (typeof result.output === 'object') {
          Object.assign(context, result.output);
        }
        context[step.toolName] = result.output;
      }
      if (result.nextContext) {
        Object.assign(context, result.nextContext);
      }

      if (result.tokenUsage) {
        totalIn += result.tokenUsage.in;
        totalOut += result.tokenUsage.out;
        totalCost += result.tokenUsage.cost;
      }
    }

    return {
      outputs,
      finalContext: context,
      totalTokens: { in: totalIn, out: totalOut },
      totalCost,
    };
  }
}
