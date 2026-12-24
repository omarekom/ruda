import { describe, expect, it } from 'vitest';
import { readPreferences, themeToRemember, writePreference } from '../src/preferences';

class MemoryStorage implements Storage {
  private readonly items = new Map<string, string>();
  get length(): number {
    return this.items.size;
  }
  clear(): void {
    this.items.clear();
  }
  getItem(key: string): string | null {
    return this.items.get(key) ?? null;
  }
  key(index: number): string | null {
    return [...this.items.keys()][index] ?? null;
  }
  removeItem(key: string): void {
    this.items.delete(key);
  }
  setItem(key: string, value: string): void {
    this.items.set(key, value);
  }
}

describe('preferences', () => {
  it('defaults to following the system, no last world, sound on and folded tools', () => {
    expect(readPreferences(new MemoryStorage())).toEqual({
      theme: undefined,
      lastWorld: undefined,
      volume: undefined,
      muted: false,
      toolsHidden: false,
      changelogSeen: undefined,
    });
  });

  it('remembers what was written', () => {
    const storage = new MemoryStorage();
    writePreference('theme', 'dark', storage);
    writePreference('lastWorld', 'w1', storage);
    writePreference('volume', 0.4, storage);
    writePreference('muted', true, storage);
    writePreference('toolsHidden', true, storage);
    writePreference('changelogSeen', '1.4', storage);
    expect(readPreferences(storage)).toEqual({
      theme: 'dark',
      lastWorld: 'w1',
      volume: 0.4,
      muted: true,
      toolsHidden: true,
      changelogSeen: '1.4',
    });
    writePreference('muted', false, storage);
    expect(storage.getItem('ruda.muted')).toBeNull();
    writePreference('lastWorld', undefined, storage);
    expect(readPreferences(storage).lastWorld).toBeUndefined();
  });

  it('ignores values it does not recognise, such as the old automatic theme', () => {
    const storage = new MemoryStorage();
    storage.setItem('ruda.theme', 'auto');
    expect(readPreferences(storage).theme).toBeUndefined();
  });

  it('ignores a volume out of range or not a number', () => {
    const storage = new MemoryStorage();
    for (const value of ['1.5', '-0.1', 'loud', '']) {
      storage.setItem('ruda.volume', value);
      expect(readPreferences(storage).volume).toBeUndefined();
    }
    storage.setItem('ruda.volume', '0');
    expect(readPreferences(storage).volume).toBe(0);
  });

  it('works without storage', () => {
    expect(readPreferences(undefined).theme).toBeUndefined();
    expect(() => writePreference('theme', 'light', undefined)).not.toThrow();
  });
});

describe('themeToRemember', () => {
  it('forgets the choice when it matches the system', () => {
    expect(themeToRemember('dark', 'dark')).toBeUndefined();
    expect(themeToRemember('light', 'light')).toBeUndefined();
  });

  it('keeps a choice that differs from the system', () => {
    expect(themeToRemember('dark', 'light')).toBe('dark');
    expect(themeToRemember('light', 'dark')).toBe('light');
  });
});
