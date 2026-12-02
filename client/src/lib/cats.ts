import { BUILTIN_CATS, type Category } from './plan';

export const CAT_COLORS = 12;
export function catLabel(id: string, custom: Category[]): string {
  return BUILTIN_CATS.find((c) => c.id === id)?.label ?? custom.find((c) => c.id === id)?.label ?? 'أخرى';
}
/** CSS variable holding the category's colour. Built-ins have fixed colours; custom ones pick from a 12-colour palette. */
export function catVar(id: string, custom: Category[]): string {
  if (BUILTIN_CATS.some((c) => c.id === id)) return `var(--c-${id})`;
  const c = custom.find((x) => x.id === id);
  return c ? `var(--k-${c.color % CAT_COLORS})` : 'var(--c-other)';
}
export const allCats = (custom: Category[]) => [...BUILTIN_CATS.map((c) => ({ id: c.id as string, label: c.label as string })), ...custom.map((c) => ({ id: c.id, label: c.label }))];
