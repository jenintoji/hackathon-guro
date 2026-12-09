/** 결정적 난수 생성기 (mulberry32). 동일 시드 → 동일 수열 */
export class Rng {
  private state: number;
  constructor(seed: number) {
    this.state = seed >>> 0 || 0x9e3779b9;
  }
  next(): number {
    let t = (this.state = (this.state + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(lo: number, hi: number) {
    return lo + (hi - lo) * this.next();
  }
  normal(mean: number, std: number) {
    const u = Math.max(this.next(), 1e-12);
    const v = this.next();
    return mean + std * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }
  /** 가중치 선택: weights 합이 0이면 null */
  pick<T extends string>(weights: Record<T, number>): T | null {
    const keys = Object.keys(weights) as T[];
    const total = keys.reduce((s, k) => s + Math.max(0, weights[k]), 0);
    if (total <= 0) return null;
    let r = this.next() * total;
    for (const k of keys) {
      r -= Math.max(0, weights[k]);
      if (r < 0) return k;
    }
    return keys[keys.length - 1];
  }
  /** dt 동안 포아송 도착 발생 여부 (rate: 개/시) */
  arrival(ratePerHour: number, dt: number) {
    return this.next() < (ratePerHour / 3600) * dt;
  }
}

/** 하위 스트림 시드 파생 (수요별 독립 스트림 → ITS 설정이 수요 생성에 영향 없음) */
export function deriveSeed(seed: number, key: string): number {
  let h = 2166136261 ^ seed;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
