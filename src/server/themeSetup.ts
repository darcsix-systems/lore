import { fileURLToPath } from 'node:url';
import { ThemeService, loadBuiltinThemes, loadTeamDefault } from './themes.ts';
import { UserConfigStore, userConfigDir } from './userconfig.ts';

/**
 * Builds the theme service from the tool's own files and the person's config folder.
 * DOCS_TOOL_CONFIG_DIR and DOCS_TOOL_TEAM_FILE exist so tests can use their own.
 */
export async function createThemeService(opts: { session?: string | null; configDir?: string; teamFile?: string; store?: UserConfigStore } = {}) {
  const here = (rel: string) => fileURLToPath(new URL(rel, import.meta.url));
  return new ThemeService({
    builtin: await loadBuiltinThemes(here('../../themes/')),
    teamDefault: await loadTeamDefault(opts.teamFile ?? process.env.DOCS_TOOL_TEAM_FILE ?? here('../../config/team.yaml')),
    user: opts.store ?? new UserConfigStore(opts.configDir ?? userConfigDir()),
    session: opts.session,
  });
}
