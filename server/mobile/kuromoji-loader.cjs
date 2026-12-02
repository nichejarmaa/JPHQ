// Phone build: kuromoji's dictionary loader over fetch (it replaces NodeDictionaryLoader in the
// engine bundle). The files are gzipped; if the web server already decoded them (Content-Encoding)
// they are used as they are.
var DictionaryLoader = require("kuromoji/src/loader/DictionaryLoader");

function FetchDictionaryLoader(dic_path) {
  DictionaryLoader.apply(this, [dic_path]);
}
FetchDictionaryLoader.prototype = Object.create(DictionaryLoader.prototype);

FetchDictionaryLoader.prototype.loadArrayBuffer = function (url, callback) {
  fetch(url)
    .then(function (res) {
      if (!res.ok) throw new Error("Could not load " + url + " (" + res.status + ")");
      return res.arrayBuffer();
    })
    .then(function (buf) {
      var head = new Uint8Array(buf, 0, 2);
      if (head[0] !== 0x1f || head[1] !== 0x8b) return buf;
      return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
    })
    .then(function (buf) { callback(null, buf); }, function (err) { callback(err, null); });
};

module.exports = FetchDictionaryLoader;
