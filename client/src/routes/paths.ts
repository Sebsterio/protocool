// URL builders shared by the route table and the pages that link to it (no component imports, so no import cycles)
export const protocolEditPath = (protocolId: string) => `/protocols/${protocolId}/edit`;
export const PRIVATE_PROTOCOLS_PATH = "/protocols/private";
export const PRIVACY_PATH = "/privacy";
export const PUBLIC_PROTOCOLS_PATH = "/protocols/public";
