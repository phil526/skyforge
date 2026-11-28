declare module '*.glb' { const b64: string; export default b64; }
declare module 'audio-bank' {
  const bank: { music: Record<string, string>; voice: Record<string, string>; sfx: Record<string, string>; meta: Record<string, { loop?: number; pad?: number }> };
  export default bank;
}
