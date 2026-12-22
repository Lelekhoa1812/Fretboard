/** An address the API does not have answers in JSON, like every other API error, not with the site's 404 page. */
const missing = () => Response.json({ error: 'There is nothing at this address.' }, { status: 404, headers: { 'Cache-Control': 'no-store' } });
export { missing as GET, missing as POST, missing as PUT, missing as PATCH, missing as DELETE };
