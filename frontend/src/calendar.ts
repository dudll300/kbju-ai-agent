export function localDay(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
export function monthDays(month: string): (string | null)[] {
  const [year, number] = month.split('-').map(Number);
  const first = new Date(year!, number! - 1, 1);
  const offset = (first.getDay() + 6) % 7;
  const days = new Date(year!, number!, 0).getDate();
  return [
    ...Array<null>(offset).fill(null),
    ...Array.from({ length: days }, (_, index) => `${month}-${String(index + 1).padStart(2, '0')}`),
  ];
}
export function moveMonth(month: string, difference: number): string {
  const [year, number] = month.split('-').map(Number);
  return localDay(new Date(year!, number! - 1 + difference, 1)).slice(0, 7);
}
