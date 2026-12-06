export function invalidMetadata(title: string, description: string): boolean {
  return broadcastMetadataReason(title, description) !== undefined;
}

export function broadcastMetadataReason(
  title: string,
  description: string,
): string | undefined {
  if (!title.trim()) return '방송 제목을 입력하십시오.';
  if (title.length > 100) return '방송 제목은 100자 이하로 입력하십시오.';
  if (description.length > 5000) {
    return '방송 설명은 5,000자 이하로 입력하십시오.';
  }
  return undefined;
}
