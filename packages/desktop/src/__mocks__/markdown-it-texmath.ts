// markdown-it-texmath is ESM-only. Mock it as a no-op markdown-it plugin.
function texmath() {}
texmath.use = () => {};
export default texmath;
module.exports = texmath;
