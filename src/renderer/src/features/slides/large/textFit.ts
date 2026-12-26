export function shrunkSize(
  drawn: number | undefined,
  requested: number,
): number | undefined {
  return drawn !== undefined && drawn < requested ? drawn : undefined;
}

export function fitMessage(size: number): string {
  return `글이 다 들어가지 않아 크기를 ${size}까지 줄였습니다.`;
}
