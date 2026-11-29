export interface CadenceTokenUsage {
  inputMiss: number;
  inputHit: number;
  output: number;
  requests: number;
  costMicros: number;
  unreported: number;
  heldMicros: number;
}

export interface CadenceTaskUsage extends CadenceTokenUsage {
  id: string;
  projectId: string | null;
  projectName?: string;
  startedAt: string;
  lastUsedAt: string;
  budgetMicros: number;
  limitReason: 'cost' | 'calls' | null;
}

export interface CadenceUsageSnapshot {
  billing?: 'supplier' | 'retail';
  balanceMicros: number;
  budgetMicros: number;
  minBudgetMicros: number;
  maxBudgetMicros: number;
  totals: CadenceTokenUsage;
  activity: Array<{ date: string; tokens: number }>;
  tasks: CadenceTaskUsage[];
}
