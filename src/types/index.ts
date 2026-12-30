// KuroEngine — Core types

// --- World types ---

export interface World {
  id: string;
  name: string;
  setting: string;
  lore: string;
  rules: string[];
  createdAt: string;
  updatedAt: string;
}

export interface Character {
  id: string;
  worldId: string;
  name: string;
  role: 'player' | 'major' | 'minor';
  description: string;
  personality: string;
  stats: Record<string, number>;
  relationships: Record<string, RelationshipEntry>;
  locationId: string | null;
  clothes: ClothingState;
  createdAt: string;
  updatedAt: string;
}

export interface RelationshipEntry {
  opinion: number;       // -100 to 100
  label: string;         // "ally", "rival", "lover", etc.
  notes: string;
}

export interface ClothingState {
  worn: ClothingItem[];
  available: ClothingItem[];
}

export interface ClothingItem {
  id: string;
  name: string;
  slot: string;          // "head", "torso", "legs", "feet", etc.
  description: string;
  stats?: Record<string, number>;
}

export interface Location {
  id: string;
  worldId: string;
  name: string;
  description: string;
  connections: string[];  // location IDs
  characters: string[];   // character IDs currently here
  features: string[];
  createdAt: string;
  updatedAt: string;
}

export interface GameEvent {
  id: string;
  worldId: string;
  type: 'narrative' | 'combat' | 'social' | 'exploration' | 'random';
  description: string;
  consequences: string[];
  timestamp: string;
}

export interface StatsBlock {
  health: number;
  maxHealth: number;
  mana: number;
  maxMana: number;
  stamina: number;
  maxStamina: number;
  attributes: Record<string, number>;
  custom: Record<string, any>;
}

// --- Tool types ---

export interface ToolInput {
  [key: string]: any;
}

export interface ToolResult {
  output: any;
  modelUsed?: string;
  tokenUsage?: { in: number; out: number; cost: number };
  nextContext?: Record<string, any>;
}

export interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, any>;   // JSON Schema
  requiresModel: boolean;
  promptFile?: string;                // path relative to prompts/
}

// --- Pipeline types ---

export interface PipelineStep {
  toolName: string;
  inputMapping: Record<string, string>;  // maps param names to context keys
}

export interface PipelineDefinition {
  name: string;
  steps: PipelineStep[];
}

export interface PipelineResult {
  outputs: Record<string, ToolResult>;
  finalContext: Record<string, any>;
  totalTokens: { in: number; out: number };
  totalCost: number;
}

// Re-export character schema and prompt structure
export * from './character-schema.js';
export * from './prompt-structure.js';

// --- Config types ---

export interface ApiConfig {
  baseUrl: string;
  endpoints: Record<string, string>;
  key: string;  // "env:VAR_NAME" or literal
}

export interface ModelConfig {
  endpoint: string;
  connection?: string;
  modelId?: string;
  context: number;
  input: ('text' | 'image')[];
  reasoning: boolean;
}

export interface PipelineOptions {
  enableReconcileEquipment?: boolean;
  reviewMode?: 'off' | 'warn' | 'strict';
  useTwoCallStartup?: boolean;
  streamReplies?: boolean;
  summarizeOnSceneChange?: boolean;
}

export interface AdvancedOptions {
  requestTimeoutSec?: number;
}

export type ImageGenProvider = 'openai-responses' | 'google-gemini' | 'alibaba-chat' | 'openai-images';

export interface ImageStylePreset {
  id: string;
  name: string;
  prompt: string;
  builtIn?: boolean;
}

export interface ImageGenConfig {
  enabled: boolean;
  autoGenerateOnStartup: boolean;
  autoGenerateNewChars: boolean;
  connection?: string;
  provider: ImageGenProvider;
  modelId: string;
  size: string;
  quality: 'low' | 'medium' | 'high';
  defaultStyleId: string;
  styles: ImageStylePreset[];
}

export interface KuroEngineConfig {
  api: ApiConfig;
  connections?: Record<string, ConnectionProfile>;
  models: Record<string, ModelConfig>;
  toolModels: Record<string, string>;
  pipelines: Record<string, string[]>;
  geminiPrefillDefaults?: import('../models/prefill.js').GeminiPrefillConfig;
  pipelineOptions?: PipelineOptions;
  advancedOptions?: AdvancedOptions;
  imageGen?: ImageGenConfig;
}

export interface ConnectionProfile {
  name: string;
  provider: 'google' | 'anthropic' | 'openai' | 'openai-responses';
  baseUrl: string;
  apiKey: string;
  auth: 'auto' | 'bearer' | 'x-api-key' | 'x-goog-api-key' | 'none';
  modelsPath: string;
}
