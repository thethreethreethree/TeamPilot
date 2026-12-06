// Writes expo-env.d.ts when it is missing, with the content Expo itself generates.
//
// Why: the file is gitignored (Expo's own advice — it regenerates it on `expo start` / `expo run`), but the test
// typecheck (tsconfig.tests.json) lists it, because it is what teaches TypeScript about `import '@/global.css'` and
// NativeWind's `className`. A fresh clone that runs `npm test` before ever starting Expo — CI, or a new machine —
// failed with "Cannot find module or type declarations for side-effect import of '@/global.css'" (Mobile app CI,
// 2026-12-06). An existing file is left untouched.
import { existsSync, writeFileSync } from 'node:fs';

const FILE = new URL('../expo-env.d.ts', import.meta.url);
if (!existsSync(FILE)) {
  writeFileSync(
    FILE,
    '/// <reference types="expo/types" />\n\n// NOTE: This file should not be edited and should be in your git ignore',
  );
  console.log('expo-env.d.ts was missing; wrote the Expo default.');
}
