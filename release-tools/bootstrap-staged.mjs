import {register} from 'node:module';
const googleEntry = process.env.MIRROR_RELEASE_TEST_GOOGLE_ENTRY;
if (!googleEntry?.startsWith('file:')) throw new Error('Explicit existing test dependency required');
register('./dependency-hook.mjs', import.meta.url, {data: {googleEntry}});
