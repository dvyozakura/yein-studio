// Feature modules in load order. Each exports setup(ctx) and optionally started(ctx).
// pages must stay last (static files are the fallback for dev routes).
import * as core from './core.mjs';
import * as auth from './dev/auth.mjs';
import * as submissions from './dev/submissions.mjs';
import * as studioApi from './dev/studio-api.mjs';
import * as download from './dev/download.mjs';
import * as play from './play/index.mjs';
import * as previews from './play/previews.mjs';
import * as common from './play/common.mjs';
import * as admin from './dev/admin.mjs';
import * as pages from './dev/pages.mjs';

export default [core, auth, submissions, studioApi, download, play, previews, common, admin, pages];
