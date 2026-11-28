import type { CategoryPreset, FieldType } from './database.types';

export interface FieldDraft {
  /** Existing field id (when editing) */
  id?: string;
  label: string;
  help_text: string;
  field_type: FieldType;
  options: string[];
  is_required: boolean;
}

export interface CategoryPresetDefinition {
  preset: CategoryPreset;
  name: string;
  icon: string;
  description: string;
  instructions: string;
  fields: FieldDraft[];
}

const field = (
  label: string,
  field_type: FieldType = 'text',
  is_required = false,
  options: string[] = [],
  help_text = '',
): FieldDraft => ({ label, field_type, is_required, options, help_text });

export const FLIP_FLOP_SIZES = [
  '27/28', '29/30', '31/32', '33/34', '35/36', '37/38', '39/40', '41/42', '43/44', '45/46', '47/48',
];

export const CATEGORY_PRESETS: CategoryPresetDefinition[] = [
  {
    preset: 'amigo_doce',
    name: 'Amigo Doce',
    icon: 'chocolate',
    description: 'Troca de chocolates, doces e outras gostosuras.',
    instructions: 'Capriche no docinho! Vale chocolate, bombom, doce caseiro ou aquela guloseima preferida.',
    fields: [
      field('Doces favoritos', 'text'),
      field('Chocolates favoritos', 'text', false, [], 'Ex.: ao leite, meio amargo, branco'),
      field('Não gosta de', 'text'),
      field('Restrições alimentares', 'text', false, [], 'Ex.: sem lactose, sem glúten, diabetes'),
      field('Outras preferências', 'long_text'),
    ],
  },
  {
    preset: 'amigo_havaiana',
    name: 'Amigo Havaiana',
    icon: 'flip-flop',
    description: 'Troca de sandálias (chinelos).',
    instructions: 'Confira a numeração e as cores preferidas antes de comprar.',
    fields: [
      field('Numeração', 'select', true, FLIP_FLOP_SIZES),
      field('Cores preferidas', 'text', true),
      field('Modelos preferidos', 'text', false, [], 'Ex.: tradicional, slim, com estampa'),
      field('Outras preferências', 'long_text'),
    ],
  },
  {
    preset: 'amigo_secreto',
    name: 'Amigo Secreto',
    icon: 'gift',
    description: 'O clássico amigo secreto de presentes.',
    instructions: '',
    fields: [
      field('Preferências de presente', 'long_text'),
      field('Interesses e hobbies', 'text'),
      field('Instruções adicionais', 'long_text'),
    ],
  },
  {
    preset: 'custom',
    name: '',
    icon: 'party',
    description: '',
    instructions: '',
    fields: [],
  },
];

export const ICON_CHOICES: Array<{ value: string; label: string }> = [
  { value: 'gift', label: 'Presente' },
  { value: 'chocolate', label: 'Chocolate' },
  { value: 'candy', label: 'Bala' },
  { value: 'flip-flop', label: 'Chinelo' },
  { value: 'party', label: 'Festa' },
  { value: 'book', label: 'Livro' },
  { value: 'coffee', label: 'Café' },
  { value: 'wine', label: 'Vinho' },
  { value: 'shirt', label: 'Roupa' },
  { value: 'gamepad', label: 'Jogos' },
  { value: 'music', label: 'Música' },
  { value: 'flower', label: 'Flor' },
  { value: 'cake', label: 'Bolo' },
  { value: 'star', label: 'Estrela' },
  { value: 'heart', label: 'Coração' },
];

export const FIELD_TYPE_LABELS: Record<FieldType, string> = {
  text: 'Texto curto',
  long_text: 'Texto longo',
  number: 'Número',
  select: 'Lista de opções',
};
