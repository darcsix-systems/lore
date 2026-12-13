// Types for third-party.mjs, which tests/licences.test.ts imports.
export interface ThirdPartyPackage {
  name: string;
  version: string;
  licence: string;
  repo: string;
  dir: string;
}
export function packages(): ThirdPartyPackage[];
export function notices(): string;
