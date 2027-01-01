export type BillTemplateSelectionSource = 'core' | 'pack' | 'merchant';

export interface BillTemplateSelection {
  billTemplate: string;
  billTemplateSource: BillTemplateSelectionSource;
}

export interface TemplateCardSelection {
  id: string;
  selectionSource: BillTemplateSelectionSource;
}

export function isTemplateCardSelected(
  billForm: BillTemplateSelection,
  card: TemplateCardSelection,
): boolean {
  return billForm.billTemplate === card.id && billForm.billTemplateSource === card.selectionSource;
}

export function isCoreBillTemplateId(value: unknown): value is 'classic' | 'compact' | 'chaaya' {
  return value === 'classic' || value === 'compact' || value === 'chaaya';
}

export function billTemplateCardDescription(
  card: { id: string; source?: string; description?: string },
  t: (key: 'billTemplateClassicDesc' | 'billTemplateCompactDesc') => string,
): string | undefined {
  if (card.source === 'plugin' || card.source === 'merchant' || card.id === 'chaaya') {
    return card.description;
  }
  return t(card.id === 'classic' ? 'billTemplateClassicDesc' : 'billTemplateCompactDesc');
}
