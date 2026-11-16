import {pathToFileURL} from 'node:url';

const origin = 'https://my.uscareerinstitute.edu';
const routes = [
  '/api/v1/get_num_unread_messages',
  '/oauth/scopes',
  '/oauth/personal-access-tokens',
  '/oauth/clients'
];

// Reports capability metadata only; never prints response bodies or credentials.
export async function checkUsciConnection({token = process.env.DQ_USCI_TOKEN} = {}) {
  const checks = await Promise.all(routes.map(async path => {
    try {
      const response = await fetch(origin + path, {
        method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(15_000),
        headers: {Accept: 'application/json', ...(token ? {Authorization: `Bearer ${token}`} : {})}
      });
      await response.body?.cancel();
      return {path, status: response.status};
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      return {path, status: null, error: error.name};
    }
  }));
  const readStatus = checks[0].status;
  return {
    origin,
    checkedAt: new Date().toISOString(),
    credentialProvided: Boolean(token),
    status: readStatus === 401 || readStatus === 403 ? 'authorization_required'
      : readStatus === 200 ? 'academic_access_unverified' : 'connection_unverified',
    canSyncAcademicRecords: false,
    reason: 'Academic endpoints and their response schema have not been verified.',
    checks
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const report = await checkUsciConnection();
  console.log(JSON.stringify(report, null, 2));
  process.exitCode = report.status === 'authorization_required' ? 2 : 1;
}
