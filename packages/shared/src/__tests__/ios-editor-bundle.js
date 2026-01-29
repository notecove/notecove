'use strict';
var NoteCoveEditorBundle = (() => {
  var pc = Object.defineProperty;
  var vx = Object.getOwnPropertyDescriptor;
  var Ex = Object.getOwnPropertyNames;
  var Ax = Object.prototype.hasOwnProperty;
  var Nx = (t, e) => {
      for (var n in e) pc(t, n, { get: e[n], enumerable: !0 });
    },
    Ix = (t, e, n, r) => {
      if ((e && typeof e == 'object') || typeof e == 'function')
        for (let o of Ex(e))
          !Ax.call(t, o) &&
            o !== n &&
            pc(t, o, { get: () => e[o], enumerable: !(r = vx(e, o)) || r.enumerable });
      return t;
    };
  var Ox = (t) => Ix(pc({}, '__esModule', { value: !0 }), t);
  var VI = {};
  Nx(VI, { default: () => FI });
  function Ne(t) {
    this.content = t;
  }
  Ne.prototype = {
    constructor: Ne,
    find: function (t) {
      for (var e = 0; e < this.content.length; e += 2) if (this.content[e] === t) return e;
      return -1;
    },
    get: function (t) {
      var e = this.find(t);
      return e == -1 ? void 0 : this.content[e + 1];
    },
    update: function (t, e, n) {
      var r = n && n != t ? this.remove(n) : this,
        o = r.find(t),
        i = r.content.slice();
      return (o == -1 ? i.push(n || t, e) : ((i[o + 1] = e), n && (i[o] = n)), new Ne(i));
    },
    remove: function (t) {
      var e = this.find(t);
      if (e == -1) return this;
      var n = this.content.slice();
      return (n.splice(e, 2), new Ne(n));
    },
    addToStart: function (t, e) {
      return new Ne([t, e].concat(this.remove(t).content));
    },
    addToEnd: function (t, e) {
      var n = this.remove(t).content.slice();
      return (n.push(t, e), new Ne(n));
    },
    addBefore: function (t, e, n) {
      var r = this.remove(e),
        o = r.content.slice(),
        i = r.find(t);
      return (o.splice(i == -1 ? o.length : i, 0, e, n), new Ne(o));
    },
    forEach: function (t) {
      for (var e = 0; e < this.content.length; e += 2) t(this.content[e], this.content[e + 1]);
    },
    prepend: function (t) {
      return ((t = Ne.from(t)), t.size ? new Ne(t.content.concat(this.subtract(t).content)) : this);
    },
    append: function (t) {
      return ((t = Ne.from(t)), t.size ? new Ne(this.subtract(t).content.concat(t.content)) : this);
    },
    subtract: function (t) {
      var e = this;
      t = Ne.from(t);
      for (var n = 0; n < t.content.length; n += 2) e = e.remove(t.content[n]);
      return e;
    },
    toObject: function () {
      var t = {};
      return (
        this.forEach(function (e, n) {
          t[e] = n;
        }),
        t
      );
    },
    get size() {
      return this.content.length >> 1;
    },
  };
  Ne.from = function (t) {
    if (t instanceof Ne) return t;
    var e = [];
    if (t) for (var n in t) e.push(n, t[n]);
    return new Ne(e);
  };
  var mc = Ne;
  function Bh(t, e, n) {
    for (let r = 0; ; r++) {
      if (r == t.childCount || r == e.childCount) return t.childCount == e.childCount ? null : n;
      let o = t.child(r),
        i = e.child(r);
      if (o == i) {
        n += o.nodeSize;
        continue;
      }
      if (!o.sameMarkup(i)) return n;
      if (o.isText && o.text != i.text) {
        for (let s = 0; o.text[s] == i.text[s]; s++) n++;
        return n;
      }
      if (o.content.size || i.content.size) {
        let s = Bh(o.content, i.content, n + 1);
        if (s != null) return s;
      }
      n += o.nodeSize;
    }
  }
  function $h(t, e, n, r) {
    for (let o = t.childCount, i = e.childCount; ; ) {
      if (o == 0 || i == 0) return o == i ? null : { a: n, b: r };
      let s = t.child(--o),
        l = e.child(--i),
        a = s.nodeSize;
      if (s == l) {
        ((n -= a), (r -= a));
        continue;
      }
      if (!s.sameMarkup(l)) return { a: n, b: r };
      if (s.isText && s.text != l.text) {
        let c = 0,
          d = Math.min(s.text.length, l.text.length);
        for (; c < d && s.text[s.text.length - c - 1] == l.text[l.text.length - c - 1]; )
          (c++, n--, r--);
        return { a: n, b: r };
      }
      if (s.content.size || l.content.size) {
        let c = $h(s.content, l.content, n - 1, r - 1);
        if (c) return c;
      }
      ((n -= a), (r -= a));
    }
  }
  var w = class t {
    constructor(e, n) {
      if (((this.content = e), (this.size = n || 0), n == null))
        for (let r = 0; r < e.length; r++) this.size += e[r].nodeSize;
    }
    nodesBetween(e, n, r, o = 0, i) {
      for (let s = 0, l = 0; l < n; s++) {
        let a = this.content[s],
          c = l + a.nodeSize;
        if (c > e && r(a, o + l, i || null, s) !== !1 && a.content.size) {
          let d = l + 1;
          a.nodesBetween(Math.max(0, e - d), Math.min(a.content.size, n - d), r, o + d);
        }
        l = c;
      }
    }
    descendants(e) {
      this.nodesBetween(0, this.size, e);
    }
    textBetween(e, n, r, o) {
      let i = '',
        s = !0;
      return (
        this.nodesBetween(
          e,
          n,
          (l, a) => {
            let c = l.isText
              ? l.text.slice(Math.max(e, a) - a, n - a)
              : l.isLeaf
                ? o
                  ? typeof o == 'function'
                    ? o(l)
                    : o
                  : l.type.spec.leafText
                    ? l.type.spec.leafText(l)
                    : ''
                : '';
            (l.isBlock && ((l.isLeaf && c) || l.isTextblock) && r && (s ? (s = !1) : (i += r)),
              (i += c));
          },
          0
        ),
        i
      );
    }
    append(e) {
      if (!e.size) return this;
      if (!this.size) return e;
      let n = this.lastChild,
        r = e.firstChild,
        o = this.content.slice(),
        i = 0;
      for (
        n.isText && n.sameMarkup(r) && ((o[o.length - 1] = n.withText(n.text + r.text)), (i = 1));
        i < e.content.length;
        i++
      )
        o.push(e.content[i]);
      return new t(o, this.size + e.size);
    }
    cut(e, n = this.size) {
      if (e == 0 && n == this.size) return this;
      let r = [],
        o = 0;
      if (n > e)
        for (let i = 0, s = 0; s < n; i++) {
          let l = this.content[i],
            a = s + l.nodeSize;
          (a > e &&
            ((s < e || a > n) &&
              (l.isText
                ? (l = l.cut(Math.max(0, e - s), Math.min(l.text.length, n - s)))
                : (l = l.cut(Math.max(0, e - s - 1), Math.min(l.content.size, n - s - 1)))),
            r.push(l),
            (o += l.nodeSize)),
            (s = a));
        }
      return new t(r, o);
    }
    cutByIndex(e, n) {
      return e == n
        ? t.empty
        : e == 0 && n == this.content.length
          ? this
          : new t(this.content.slice(e, n));
    }
    replaceChild(e, n) {
      let r = this.content[e];
      if (r == n) return this;
      let o = this.content.slice(),
        i = this.size + n.nodeSize - r.nodeSize;
      return ((o[e] = n), new t(o, i));
    }
    addToStart(e) {
      return new t([e].concat(this.content), this.size + e.nodeSize);
    }
    addToEnd(e) {
      return new t(this.content.concat(e), this.size + e.nodeSize);
    }
    eq(e) {
      if (this.content.length != e.content.length) return !1;
      for (let n = 0; n < this.content.length; n++)
        if (!this.content[n].eq(e.content[n])) return !1;
      return !0;
    }
    get firstChild() {
      return this.content.length ? this.content[0] : null;
    }
    get lastChild() {
      return this.content.length ? this.content[this.content.length - 1] : null;
    }
    get childCount() {
      return this.content.length;
    }
    child(e) {
      let n = this.content[e];
      if (!n) throw new RangeError('Index ' + e + ' out of range for ' + this);
      return n;
    }
    maybeChild(e) {
      return this.content[e] || null;
    }
    forEach(e) {
      for (let n = 0, r = 0; n < this.content.length; n++) {
        let o = this.content[n];
        (e(o, r, n), (r += o.nodeSize));
      }
    }
    findDiffStart(e, n = 0) {
      return Bh(this, e, n);
    }
    findDiffEnd(e, n = this.size, r = e.size) {
      return $h(this, e, n, r);
    }
    findIndex(e) {
      if (e == 0) return is(0, e);
      if (e == this.size) return is(this.content.length, e);
      if (e > this.size || e < 0)
        throw new RangeError(`Position ${e} outside of fragment (${this})`);
      for (let n = 0, r = 0; ; n++) {
        let o = this.child(n),
          i = r + o.nodeSize;
        if (i >= e) return i == e ? is(n + 1, i) : is(n, r);
        r = i;
      }
    }
    toString() {
      return '<' + this.toStringInner() + '>';
    }
    toStringInner() {
      return this.content.join(', ');
    }
    toJSON() {
      return this.content.length ? this.content.map((e) => e.toJSON()) : null;
    }
    static fromJSON(e, n) {
      if (!n) return t.empty;
      if (!Array.isArray(n)) throw new RangeError('Invalid input for Fragment.fromJSON');
      return new t(n.map(e.nodeFromJSON));
    }
    static fromArray(e) {
      if (!e.length) return t.empty;
      let n,
        r = 0;
      for (let o = 0; o < e.length; o++) {
        let i = e[o];
        ((r += i.nodeSize),
          o && i.isText && e[o - 1].sameMarkup(i)
            ? (n || (n = e.slice(0, o)),
              (n[n.length - 1] = i.withText(n[n.length - 1].text + i.text)))
            : n && n.push(i));
      }
      return new t(n || e, r);
    }
    static from(e) {
      if (!e) return t.empty;
      if (e instanceof t) return e;
      if (Array.isArray(e)) return this.fromArray(e);
      if (e.attrs) return new t([e], e.nodeSize);
      throw new RangeError(
        'Can not convert ' +
          e +
          ' to a Fragment' +
          (e.nodesBetween ? ' (looks like multiple versions of prosemirror-model were loaded)' : '')
      );
    }
  };
  w.empty = new w([], 0);
  var gc = { index: 0, offset: 0 };
  function is(t, e) {
    return ((gc.index = t), (gc.offset = e), gc);
  }
  function ls(t, e) {
    if (t === e) return !0;
    if (!(t && typeof t == 'object') || !(e && typeof e == 'object')) return !1;
    let n = Array.isArray(t);
    if (Array.isArray(e) != n) return !1;
    if (n) {
      if (t.length != e.length) return !1;
      for (let r = 0; r < t.length; r++) if (!ls(t[r], e[r])) return !1;
    } else {
      for (let r in t) if (!(r in e) || !ls(t[r], e[r])) return !1;
      for (let r in e) if (!(r in t)) return !1;
    }
    return !0;
  }
  var j = class t {
    constructor(e, n) {
      ((this.type = e), (this.attrs = n));
    }
    addToSet(e) {
      let n,
        r = !1;
      for (let o = 0; o < e.length; o++) {
        let i = e[o];
        if (this.eq(i)) return e;
        if (this.type.excludes(i.type)) n || (n = e.slice(0, o));
        else {
          if (i.type.excludes(this.type)) return e;
          (!r && i.type.rank > this.type.rank && (n || (n = e.slice(0, o)), n.push(this), (r = !0)),
            n && n.push(i));
        }
      }
      return (n || (n = e.slice()), r || n.push(this), n);
    }
    removeFromSet(e) {
      for (let n = 0; n < e.length; n++)
        if (this.eq(e[n])) return e.slice(0, n).concat(e.slice(n + 1));
      return e;
    }
    isInSet(e) {
      for (let n = 0; n < e.length; n++) if (this.eq(e[n])) return !0;
      return !1;
    }
    eq(e) {
      return this == e || (this.type == e.type && ls(this.attrs, e.attrs));
    }
    toJSON() {
      let e = { type: this.type.name };
      for (let n in this.attrs) {
        e.attrs = this.attrs;
        break;
      }
      return e;
    }
    static fromJSON(e, n) {
      if (!n) throw new RangeError('Invalid input for Mark.fromJSON');
      let r = e.marks[n.type];
      if (!r) throw new RangeError(`There is no mark type ${n.type} in this schema`);
      let o = r.create(n.attrs);
      return (r.checkAttrs(o.attrs), o);
    }
    static sameSet(e, n) {
      if (e == n) return !0;
      if (e.length != n.length) return !1;
      for (let r = 0; r < e.length; r++) if (!e[r].eq(n[r])) return !1;
      return !0;
    }
    static setFrom(e) {
      if (!e || (Array.isArray(e) && e.length == 0)) return t.none;
      if (e instanceof t) return [e];
      let n = e.slice();
      return (n.sort((r, o) => r.type.rank - o.type.rank), n);
    }
  };
  j.none = [];
  var Fn = class extends Error {},
    C = class t {
      constructor(e, n, r) {
        ((this.content = e), (this.openStart = n), (this.openEnd = r));
      }
      get size() {
        return this.content.size - this.openStart - this.openEnd;
      }
      insertAt(e, n) {
        let r = Uh(this.content, e + this.openStart, n);
        return r && new t(r, this.openStart, this.openEnd);
      }
      removeBetween(e, n) {
        return new t(
          zh(this.content, e + this.openStart, n + this.openStart),
          this.openStart,
          this.openEnd
        );
      }
      eq(e) {
        return (
          this.content.eq(e.content) && this.openStart == e.openStart && this.openEnd == e.openEnd
        );
      }
      toString() {
        return this.content + '(' + this.openStart + ',' + this.openEnd + ')';
      }
      toJSON() {
        if (!this.content.size) return null;
        let e = { content: this.content.toJSON() };
        return (
          this.openStart > 0 && (e.openStart = this.openStart),
          this.openEnd > 0 && (e.openEnd = this.openEnd),
          e
        );
      }
      static fromJSON(e, n) {
        if (!n) return t.empty;
        let r = n.openStart || 0,
          o = n.openEnd || 0;
        if (typeof r != 'number' || typeof o != 'number')
          throw new RangeError('Invalid input for Slice.fromJSON');
        return new t(w.fromJSON(e, n.content), r, o);
      }
      static maxOpen(e, n = !0) {
        let r = 0,
          o = 0;
        for (
          let i = e.firstChild;
          i && !i.isLeaf && (n || !i.type.spec.isolating);
          i = i.firstChild
        )
          r++;
        for (let i = e.lastChild; i && !i.isLeaf && (n || !i.type.spec.isolating); i = i.lastChild)
          o++;
        return new t(e, r, o);
      }
    };
  C.empty = new C(w.empty, 0, 0);
  function zh(t, e, n) {
    let { index: r, offset: o } = t.findIndex(e),
      i = t.maybeChild(r),
      { index: s, offset: l } = t.findIndex(n);
    if (o == e || i.isText) {
      if (l != n && !t.child(s).isText) throw new RangeError('Removing non-flat range');
      return t.cut(0, e).append(t.cut(n));
    }
    if (r != s) throw new RangeError('Removing non-flat range');
    return t.replaceChild(r, i.copy(zh(i.content, e - o - 1, n - o - 1)));
  }
  function Uh(t, e, n, r) {
    let { index: o, offset: i } = t.findIndex(e),
      s = t.maybeChild(o);
    if (i == e || s.isText)
      return r && !r.canReplace(o, o, n) ? null : t.cut(0, e).append(n).append(t.cut(e));
    let l = Uh(s.content, e - i - 1, n, s);
    return l && t.replaceChild(o, s.copy(l));
  }
  function Dx(t, e, n) {
    if (n.openStart > t.depth) throw new Fn('Inserted content deeper than insertion position');
    if (t.depth - n.openStart != e.depth - n.openEnd) throw new Fn('Inconsistent open depths');
    return Hh(t, e, n, 0);
  }
  function Hh(t, e, n, r) {
    let o = t.index(r),
      i = t.node(r);
    if (o == e.index(r) && r < t.depth - n.openStart) {
      let s = Hh(t, e, n, r + 1);
      return i.copy(i.content.replaceChild(o, s));
    } else if (n.content.size)
      if (!n.openStart && !n.openEnd && t.depth == r && e.depth == r) {
        let s = t.parent,
          l = s.content;
        return Hn(s, l.cut(0, t.parentOffset).append(n.content).append(l.cut(e.parentOffset)));
      } else {
        let { start: s, end: l } = Rx(n, t);
        return Hn(i, Vh(t, s, l, e, r));
      }
    else return Hn(i, as(t, e, r));
  }
  function Fh(t, e) {
    if (!e.type.compatibleContent(t.type))
      throw new Fn('Cannot join ' + e.type.name + ' onto ' + t.type.name);
  }
  function bc(t, e, n) {
    let r = t.node(n);
    return (Fh(r, e.node(n)), r);
  }
  function Un(t, e) {
    let n = e.length - 1;
    n >= 0 && t.isText && t.sameMarkup(e[n]) ? (e[n] = t.withText(e[n].text + t.text)) : e.push(t);
  }
  function Eo(t, e, n, r) {
    let o = (e || t).node(n),
      i = 0,
      s = e ? e.index(n) : o.childCount;
    t && ((i = t.index(n)), t.depth > n ? i++ : t.textOffset && (Un(t.nodeAfter, r), i++));
    for (let l = i; l < s; l++) Un(o.child(l), r);
    e && e.depth == n && e.textOffset && Un(e.nodeBefore, r);
  }
  function Hn(t, e) {
    return (t.type.checkContent(e), t.copy(e));
  }
  function Vh(t, e, n, r, o) {
    let i = t.depth > o && bc(t, e, o + 1),
      s = r.depth > o && bc(n, r, o + 1),
      l = [];
    return (
      Eo(null, t, o, l),
      i && s && e.index(o) == n.index(o)
        ? (Fh(i, s), Un(Hn(i, Vh(t, e, n, r, o + 1)), l))
        : (i && Un(Hn(i, as(t, e, o + 1)), l), Eo(e, n, o, l), s && Un(Hn(s, as(n, r, o + 1)), l)),
      Eo(r, null, o, l),
      new w(l)
    );
  }
  function as(t, e, n) {
    let r = [];
    if ((Eo(null, t, n, r), t.depth > n)) {
      let o = bc(t, e, n + 1);
      Un(Hn(o, as(t, e, n + 1)), r);
    }
    return (Eo(e, null, n, r), new w(r));
  }
  function Rx(t, e) {
    let n = e.depth - t.openStart,
      o = e.node(n).copy(t.content);
    for (let i = n - 1; i >= 0; i--) o = e.node(i).copy(w.from(o));
    return {
      start: o.resolveNoCache(t.openStart + n),
      end: o.resolveNoCache(o.content.size - t.openEnd - n),
    };
  }
  var cs = class t {
      constructor(e, n, r) {
        ((this.pos = e), (this.path = n), (this.parentOffset = r), (this.depth = n.length / 3 - 1));
      }
      resolveDepth(e) {
        return e == null ? this.depth : e < 0 ? this.depth + e : e;
      }
      get parent() {
        return this.node(this.depth);
      }
      get doc() {
        return this.node(0);
      }
      node(e) {
        return this.path[this.resolveDepth(e) * 3];
      }
      index(e) {
        return this.path[this.resolveDepth(e) * 3 + 1];
      }
      indexAfter(e) {
        return (
          (e = this.resolveDepth(e)),
          this.index(e) + (e == this.depth && !this.textOffset ? 0 : 1)
        );
      }
      start(e) {
        return ((e = this.resolveDepth(e)), e == 0 ? 0 : this.path[e * 3 - 1] + 1);
      }
      end(e) {
        return ((e = this.resolveDepth(e)), this.start(e) + this.node(e).content.size);
      }
      before(e) {
        if (((e = this.resolveDepth(e)), !e))
          throw new RangeError('There is no position before the top-level node');
        return e == this.depth + 1 ? this.pos : this.path[e * 3 - 1];
      }
      after(e) {
        if (((e = this.resolveDepth(e)), !e))
          throw new RangeError('There is no position after the top-level node');
        return e == this.depth + 1 ? this.pos : this.path[e * 3 - 1] + this.path[e * 3].nodeSize;
      }
      get textOffset() {
        return this.pos - this.path[this.path.length - 1];
      }
      get nodeAfter() {
        let e = this.parent,
          n = this.index(this.depth);
        if (n == e.childCount) return null;
        let r = this.pos - this.path[this.path.length - 1],
          o = e.child(n);
        return r ? e.child(n).cut(r) : o;
      }
      get nodeBefore() {
        let e = this.index(this.depth),
          n = this.pos - this.path[this.path.length - 1];
        return n ? this.parent.child(e).cut(0, n) : e == 0 ? null : this.parent.child(e - 1);
      }
      posAtIndex(e, n) {
        n = this.resolveDepth(n);
        let r = this.path[n * 3],
          o = n == 0 ? 0 : this.path[n * 3 - 1] + 1;
        for (let i = 0; i < e; i++) o += r.child(i).nodeSize;
        return o;
      }
      marks() {
        let e = this.parent,
          n = this.index();
        if (e.content.size == 0) return j.none;
        if (this.textOffset) return e.child(n).marks;
        let r = e.maybeChild(n - 1),
          o = e.maybeChild(n);
        if (!r) {
          let l = r;
          ((r = o), (o = l));
        }
        let i = r.marks;
        for (var s = 0; s < i.length; s++)
          i[s].type.spec.inclusive === !1 &&
            (!o || !i[s].isInSet(o.marks)) &&
            (i = i[s--].removeFromSet(i));
        return i;
      }
      marksAcross(e) {
        let n = this.parent.maybeChild(this.index());
        if (!n || !n.isInline) return null;
        let r = n.marks,
          o = e.parent.maybeChild(e.index());
        for (var i = 0; i < r.length; i++)
          r[i].type.spec.inclusive === !1 &&
            (!o || !r[i].isInSet(o.marks)) &&
            (r = r[i--].removeFromSet(r));
        return r;
      }
      sharedDepth(e) {
        for (let n = this.depth; n > 0; n--) if (this.start(n) <= e && this.end(n) >= e) return n;
        return 0;
      }
      blockRange(e = this, n) {
        if (e.pos < this.pos) return e.blockRange(this);
        for (
          let r = this.depth - (this.parent.inlineContent || this.pos == e.pos ? 1 : 0);
          r >= 0;
          r--
        )
          if (e.pos <= this.end(r) && (!n || n(this.node(r)))) return new Vn(this, e, r);
        return null;
      }
      sameParent(e) {
        return this.pos - this.parentOffset == e.pos - e.parentOffset;
      }
      max(e) {
        return e.pos > this.pos ? e : this;
      }
      min(e) {
        return e.pos < this.pos ? e : this;
      }
      toString() {
        let e = '';
        for (let n = 1; n <= this.depth; n++)
          e += (e ? '/' : '') + this.node(n).type.name + '_' + this.index(n - 1);
        return e + ':' + this.parentOffset;
      }
      static resolve(e, n) {
        if (!(n >= 0 && n <= e.content.size))
          throw new RangeError('Position ' + n + ' out of range');
        let r = [],
          o = 0,
          i = n;
        for (let s = e; ; ) {
          let { index: l, offset: a } = s.content.findIndex(i),
            c = i - a;
          if ((r.push(s, l, o + a), !c || ((s = s.child(l)), s.isText))) break;
          ((i = c - 1), (o += a + 1));
        }
        return new t(n, r, i);
      }
      static resolveCached(e, n) {
        let r = Ah.get(e);
        if (r)
          for (let i = 0; i < r.elts.length; i++) {
            let s = r.elts[i];
            if (s.pos == n) return s;
          }
        else Ah.set(e, (r = new wc()));
        let o = (r.elts[r.i] = t.resolve(e, n));
        return ((r.i = (r.i + 1) % Lx), o);
      }
    },
    wc = class {
      constructor() {
        ((this.elts = []), (this.i = 0));
      }
    },
    Lx = 12,
    Ah = new WeakMap(),
    Vn = class {
      constructor(e, n, r) {
        ((this.$from = e), (this.$to = n), (this.depth = r));
      }
      get start() {
        return this.$from.before(this.depth + 1);
      }
      get end() {
        return this.$to.after(this.depth + 1);
      }
      get parent() {
        return this.$from.node(this.depth);
      }
      get startIndex() {
        return this.$from.index(this.depth);
      }
      get endIndex() {
        return this.$to.indexAfter(this.depth);
      }
    },
    Px = Object.create(null),
    je = class t {
      constructor(e, n, r, o = j.none) {
        ((this.type = e), (this.attrs = n), (this.marks = o), (this.content = r || w.empty));
      }
      get children() {
        return this.content.content;
      }
      get nodeSize() {
        return this.isLeaf ? 1 : 2 + this.content.size;
      }
      get childCount() {
        return this.content.childCount;
      }
      child(e) {
        return this.content.child(e);
      }
      maybeChild(e) {
        return this.content.maybeChild(e);
      }
      forEach(e) {
        this.content.forEach(e);
      }
      nodesBetween(e, n, r, o = 0) {
        this.content.nodesBetween(e, n, r, o, this);
      }
      descendants(e) {
        this.nodesBetween(0, this.content.size, e);
      }
      get textContent() {
        return this.isLeaf && this.type.spec.leafText
          ? this.type.spec.leafText(this)
          : this.textBetween(0, this.content.size, '');
      }
      textBetween(e, n, r, o) {
        return this.content.textBetween(e, n, r, o);
      }
      get firstChild() {
        return this.content.firstChild;
      }
      get lastChild() {
        return this.content.lastChild;
      }
      eq(e) {
        return this == e || (this.sameMarkup(e) && this.content.eq(e.content));
      }
      sameMarkup(e) {
        return this.hasMarkup(e.type, e.attrs, e.marks);
      }
      hasMarkup(e, n, r) {
        return (
          this.type == e &&
          ls(this.attrs, n || e.defaultAttrs || Px) &&
          j.sameSet(this.marks, r || j.none)
        );
      }
      copy(e = null) {
        return e == this.content ? this : new t(this.type, this.attrs, e, this.marks);
      }
      mark(e) {
        return e == this.marks ? this : new t(this.type, this.attrs, this.content, e);
      }
      cut(e, n = this.content.size) {
        return e == 0 && n == this.content.size ? this : this.copy(this.content.cut(e, n));
      }
      slice(e, n = this.content.size, r = !1) {
        if (e == n) return C.empty;
        let o = this.resolve(e),
          i = this.resolve(n),
          s = r ? 0 : o.sharedDepth(n),
          l = o.start(s),
          c = o.node(s).content.cut(o.pos - l, i.pos - l);
        return new C(c, o.depth - s, i.depth - s);
      }
      replace(e, n, r) {
        return Dx(this.resolve(e), this.resolve(n), r);
      }
      nodeAt(e) {
        for (let n = this; ; ) {
          let { index: r, offset: o } = n.content.findIndex(e);
          if (((n = n.maybeChild(r)), !n)) return null;
          if (o == e || n.isText) return n;
          e -= o + 1;
        }
      }
      childAfter(e) {
        let { index: n, offset: r } = this.content.findIndex(e);
        return { node: this.content.maybeChild(n), index: n, offset: r };
      }
      childBefore(e) {
        if (e == 0) return { node: null, index: 0, offset: 0 };
        let { index: n, offset: r } = this.content.findIndex(e);
        if (r < e) return { node: this.content.child(n), index: n, offset: r };
        let o = this.content.child(n - 1);
        return { node: o, index: n - 1, offset: r - o.nodeSize };
      }
      resolve(e) {
        return cs.resolveCached(this, e);
      }
      resolveNoCache(e) {
        return cs.resolve(this, e);
      }
      rangeHasMark(e, n, r) {
        let o = !1;
        return (n > e && this.nodesBetween(e, n, (i) => (r.isInSet(i.marks) && (o = !0), !o)), o);
      }
      get isBlock() {
        return this.type.isBlock;
      }
      get isTextblock() {
        return this.type.isTextblock;
      }
      get inlineContent() {
        return this.type.inlineContent;
      }
      get isInline() {
        return this.type.isInline;
      }
      get isText() {
        return this.type.isText;
      }
      get isLeaf() {
        return this.type.isLeaf;
      }
      get isAtom() {
        return this.type.isAtom;
      }
      toString() {
        if (this.type.spec.toDebugString) return this.type.spec.toDebugString(this);
        let e = this.type.name;
        return (
          this.content.size && (e += '(' + this.content.toStringInner() + ')'),
          Wh(this.marks, e)
        );
      }
      contentMatchAt(e) {
        let n = this.type.contentMatch.matchFragment(this.content, 0, e);
        if (!n) throw new Error('Called contentMatchAt on a node with invalid content');
        return n;
      }
      canReplace(e, n, r = w.empty, o = 0, i = r.childCount) {
        let s = this.contentMatchAt(e).matchFragment(r, o, i),
          l = s && s.matchFragment(this.content, n);
        if (!l || !l.validEnd) return !1;
        for (let a = o; a < i; a++) if (!this.type.allowsMarks(r.child(a).marks)) return !1;
        return !0;
      }
      canReplaceWith(e, n, r, o) {
        if (o && !this.type.allowsMarks(o)) return !1;
        let i = this.contentMatchAt(e).matchType(r),
          s = i && i.matchFragment(this.content, n);
        return s ? s.validEnd : !1;
      }
      canAppend(e) {
        return e.content.size
          ? this.canReplace(this.childCount, this.childCount, e.content)
          : this.type.compatibleContent(e.type);
      }
      check() {
        (this.type.checkContent(this.content), this.type.checkAttrs(this.attrs));
        let e = j.none;
        for (let n = 0; n < this.marks.length; n++) {
          let r = this.marks[n];
          (r.type.checkAttrs(r.attrs), (e = r.addToSet(e)));
        }
        if (!j.sameSet(e, this.marks))
          throw new RangeError(
            `Invalid collection of marks for node ${this.type.name}: ${this.marks.map((n) => n.type.name)}`
          );
        this.content.forEach((n) => n.check());
      }
      toJSON() {
        let e = { type: this.type.name };
        for (let n in this.attrs) {
          e.attrs = this.attrs;
          break;
        }
        return (
          this.content.size && (e.content = this.content.toJSON()),
          this.marks.length && (e.marks = this.marks.map((n) => n.toJSON())),
          e
        );
      }
      static fromJSON(e, n) {
        if (!n) throw new RangeError('Invalid input for Node.fromJSON');
        let r;
        if (n.marks) {
          if (!Array.isArray(n.marks)) throw new RangeError('Invalid mark data for Node.fromJSON');
          r = n.marks.map(e.markFromJSON);
        }
        if (n.type == 'text') {
          if (typeof n.text != 'string') throw new RangeError('Invalid text node in JSON');
          return e.text(n.text, r);
        }
        let o = w.fromJSON(e, n.content),
          i = e.nodeType(n.type).create(n.attrs, o, r);
        return (i.type.checkAttrs(i.attrs), i);
      }
    };
  je.prototype.text = void 0;
  var xc = class t extends je {
    constructor(e, n, r, o) {
      if ((super(e, n, null, o), !r)) throw new RangeError('Empty text nodes are not allowed');
      this.text = r;
    }
    toString() {
      return this.type.spec.toDebugString
        ? this.type.spec.toDebugString(this)
        : Wh(this.marks, JSON.stringify(this.text));
    }
    get textContent() {
      return this.text;
    }
    textBetween(e, n) {
      return this.text.slice(e, n);
    }
    get nodeSize() {
      return this.text.length;
    }
    mark(e) {
      return e == this.marks ? this : new t(this.type, this.attrs, this.text, e);
    }
    withText(e) {
      return e == this.text ? this : new t(this.type, this.attrs, e, this.marks);
    }
    cut(e = 0, n = this.text.length) {
      return e == 0 && n == this.text.length ? this : this.withText(this.text.slice(e, n));
    }
    eq(e) {
      return this.sameMarkup(e) && this.text == e.text;
    }
    toJSON() {
      let e = super.toJSON();
      return ((e.text = this.text), e);
    }
  };
  function Wh(t, e) {
    for (let n = t.length - 1; n >= 0; n--) e = t[n].type.name + '(' + e + ')';
    return e;
  }
  var Wn = class t {
    constructor(e) {
      ((this.validEnd = e), (this.next = []), (this.wrapCache = []));
    }
    static parse(e, n) {
      let r = new kc(e, n);
      if (r.next == null) return t.empty;
      let o = jh(r);
      r.next && r.err('Unexpected trailing text');
      let i = Fx(Hx(o));
      return (Vx(i, r), i);
    }
    matchType(e) {
      for (let n = 0; n < this.next.length; n++)
        if (this.next[n].type == e) return this.next[n].next;
      return null;
    }
    matchFragment(e, n = 0, r = e.childCount) {
      let o = this;
      for (let i = n; o && i < r; i++) o = o.matchType(e.child(i).type);
      return o;
    }
    get inlineContent() {
      return this.next.length != 0 && this.next[0].type.isInline;
    }
    get defaultType() {
      for (let e = 0; e < this.next.length; e++) {
        let { type: n } = this.next[e];
        if (!(n.isText || n.hasRequiredAttrs())) return n;
      }
      return null;
    }
    compatible(e) {
      for (let n = 0; n < this.next.length; n++)
        for (let r = 0; r < e.next.length; r++) if (this.next[n].type == e.next[r].type) return !0;
      return !1;
    }
    fillBefore(e, n = !1, r = 0) {
      let o = [this];
      function i(s, l) {
        let a = s.matchFragment(e, r);
        if (a && (!n || a.validEnd)) return w.from(l.map((c) => c.createAndFill()));
        for (let c = 0; c < s.next.length; c++) {
          let { type: d, next: u } = s.next[c];
          if (!(d.isText || d.hasRequiredAttrs()) && o.indexOf(u) == -1) {
            o.push(u);
            let f = i(u, l.concat(d));
            if (f) return f;
          }
        }
        return null;
      }
      return i(this, []);
    }
    findWrapping(e) {
      for (let r = 0; r < this.wrapCache.length; r += 2)
        if (this.wrapCache[r] == e) return this.wrapCache[r + 1];
      let n = this.computeWrapping(e);
      return (this.wrapCache.push(e, n), n);
    }
    computeWrapping(e) {
      let n = Object.create(null),
        r = [{ match: this, type: null, via: null }];
      for (; r.length; ) {
        let o = r.shift(),
          i = o.match;
        if (i.matchType(e)) {
          let s = [];
          for (let l = o; l.type; l = l.via) s.push(l.type);
          return s.reverse();
        }
        for (let s = 0; s < i.next.length; s++) {
          let { type: l, next: a } = i.next[s];
          !l.isLeaf &&
            !l.hasRequiredAttrs() &&
            !(l.name in n) &&
            (!o.type || a.validEnd) &&
            (r.push({ match: l.contentMatch, type: l, via: o }), (n[l.name] = !0));
        }
      }
      return null;
    }
    get edgeCount() {
      return this.next.length;
    }
    edge(e) {
      if (e >= this.next.length)
        throw new RangeError(`There's no ${e}th edge in this content match`);
      return this.next[e];
    }
    toString() {
      let e = [];
      function n(r) {
        e.push(r);
        for (let o = 0; o < r.next.length; o++)
          e.indexOf(r.next[o].next) == -1 && n(r.next[o].next);
      }
      return (
        n(this),
        e.map((r, o) => {
          let i = o + (r.validEnd ? '*' : ' ') + ' ';
          for (let s = 0; s < r.next.length; s++)
            i += (s ? ', ' : '') + r.next[s].type.name + '->' + e.indexOf(r.next[s].next);
          return i;
        }).join(`
`)
      );
    }
  };
  Wn.empty = new Wn(!0);
  var kc = class {
    constructor(e, n) {
      ((this.string = e),
        (this.nodeTypes = n),
        (this.inline = null),
        (this.pos = 0),
        (this.tokens = e.split(/\s*(?=\b|\W|$)/)),
        this.tokens[this.tokens.length - 1] == '' && this.tokens.pop(),
        this.tokens[0] == '' && this.tokens.shift());
    }
    get next() {
      return this.tokens[this.pos];
    }
    eat(e) {
      return this.next == e && (this.pos++ || !0);
    }
    err(e) {
      throw new SyntaxError(e + " (in content expression '" + this.string + "')");
    }
  };
  function jh(t) {
    let e = [];
    do e.push(_x(t));
    while (t.eat('|'));
    return e.length == 1 ? e[0] : { type: 'choice', exprs: e };
  }
  function _x(t) {
    let e = [];
    do e.push(Bx(t));
    while (t.next && t.next != ')' && t.next != '|');
    return e.length == 1 ? e[0] : { type: 'seq', exprs: e };
  }
  function Bx(t) {
    let e = Ux(t);
    for (;;)
      if (t.eat('+')) e = { type: 'plus', expr: e };
      else if (t.eat('*')) e = { type: 'star', expr: e };
      else if (t.eat('?')) e = { type: 'opt', expr: e };
      else if (t.eat('{')) e = $x(t, e);
      else break;
    return e;
  }
  function Nh(t) {
    /\D/.test(t.next) && t.err("Expected number, got '" + t.next + "'");
    let e = Number(t.next);
    return (t.pos++, e);
  }
  function $x(t, e) {
    let n = Nh(t),
      r = n;
    return (
      t.eat(',') && (t.next != '}' ? (r = Nh(t)) : (r = -1)),
      t.eat('}') || t.err('Unclosed braced range'),
      { type: 'range', min: n, max: r, expr: e }
    );
  }
  function zx(t, e) {
    let n = t.nodeTypes,
      r = n[e];
    if (r) return [r];
    let o = [];
    for (let i in n) {
      let s = n[i];
      s.isInGroup(e) && o.push(s);
    }
    return (o.length == 0 && t.err("No node type or group '" + e + "' found"), o);
  }
  function Ux(t) {
    if (t.eat('(')) {
      let e = jh(t);
      return (t.eat(')') || t.err('Missing closing paren'), e);
    } else if (/\W/.test(t.next)) t.err("Unexpected token '" + t.next + "'");
    else {
      let e = zx(t, t.next).map(
        (n) => (
          t.inline == null
            ? (t.inline = n.isInline)
            : t.inline != n.isInline && t.err('Mixing inline and block content'),
          { type: 'name', value: n }
        )
      );
      return (t.pos++, e.length == 1 ? e[0] : { type: 'choice', exprs: e });
    }
  }
  function Hx(t) {
    let e = [[]];
    return (o(i(t, 0), n()), e);
    function n() {
      return e.push([]) - 1;
    }
    function r(s, l, a) {
      let c = { term: a, to: l };
      return (e[s].push(c), c);
    }
    function o(s, l) {
      s.forEach((a) => (a.to = l));
    }
    function i(s, l) {
      if (s.type == 'choice') return s.exprs.reduce((a, c) => a.concat(i(c, l)), []);
      if (s.type == 'seq')
        for (let a = 0; ; a++) {
          let c = i(s.exprs[a], l);
          if (a == s.exprs.length - 1) return c;
          o(c, (l = n()));
        }
      else if (s.type == 'star') {
        let a = n();
        return (r(l, a), o(i(s.expr, a), a), [r(a)]);
      } else if (s.type == 'plus') {
        let a = n();
        return (o(i(s.expr, l), a), o(i(s.expr, a), a), [r(a)]);
      } else {
        if (s.type == 'opt') return [r(l)].concat(i(s.expr, l));
        if (s.type == 'range') {
          let a = l;
          for (let c = 0; c < s.min; c++) {
            let d = n();
            (o(i(s.expr, a), d), (a = d));
          }
          if (s.max == -1) o(i(s.expr, a), a);
          else
            for (let c = s.min; c < s.max; c++) {
              let d = n();
              (r(a, d), o(i(s.expr, a), d), (a = d));
            }
          return [r(a)];
        } else {
          if (s.type == 'name') return [r(l, void 0, s.value)];
          throw new Error('Unknown expr type');
        }
      }
    }
  }
  function Kh(t, e) {
    return e - t;
  }
  function Ih(t, e) {
    let n = [];
    return (r(e), n.sort(Kh));
    function r(o) {
      let i = t[o];
      if (i.length == 1 && !i[0].term) return r(i[0].to);
      n.push(o);
      for (let s = 0; s < i.length; s++) {
        let { term: l, to: a } = i[s];
        !l && n.indexOf(a) == -1 && r(a);
      }
    }
  }
  function Fx(t) {
    let e = Object.create(null);
    return n(Ih(t, 0));
    function n(r) {
      let o = [];
      r.forEach((s) => {
        t[s].forEach(({ term: l, to: a }) => {
          if (!l) return;
          let c;
          for (let d = 0; d < o.length; d++) o[d][0] == l && (c = o[d][1]);
          Ih(t, a).forEach((d) => {
            (c || o.push([l, (c = [])]), c.indexOf(d) == -1 && c.push(d));
          });
        });
      });
      let i = (e[r.join(',')] = new Wn(r.indexOf(t.length - 1) > -1));
      for (let s = 0; s < o.length; s++) {
        let l = o[s][1].sort(Kh);
        i.next.push({ type: o[s][0], next: e[l.join(',')] || n(l) });
      }
      return i;
    }
  }
  function Vx(t, e) {
    for (let n = 0, r = [t]; n < r.length; n++) {
      let o = r[n],
        i = !o.validEnd,
        s = [];
      for (let l = 0; l < o.next.length; l++) {
        let { type: a, next: c } = o.next[l];
        (s.push(a.name),
          i && !(a.isText || a.hasRequiredAttrs()) && (i = !1),
          r.indexOf(c) == -1 && r.push(c));
      }
      i &&
        e.err(
          'Only non-generatable nodes (' +
            s.join(', ') +
            ') in a required position (see https://prosemirror.net/docs/guide/#generatable)'
        );
    }
  }
  function qh(t) {
    let e = Object.create(null);
    for (let n in t) {
      let r = t[n];
      if (!r.hasDefault) return null;
      e[n] = r.default;
    }
    return e;
  }
  function Yh(t, e) {
    let n = Object.create(null);
    for (let r in t) {
      let o = e && e[r];
      if (o === void 0) {
        let i = t[r];
        if (i.hasDefault) o = i.default;
        else throw new RangeError('No value supplied for attribute ' + r);
      }
      n[r] = o;
    }
    return n;
  }
  function Jh(t, e, n, r) {
    for (let o in e)
      if (!(o in t)) throw new RangeError(`Unsupported attribute ${o} for ${n} of type ${o}`);
    for (let o in t) {
      let i = t[o];
      i.validate && i.validate(e[o]);
    }
  }
  function Gh(t, e) {
    let n = Object.create(null);
    if (e) for (let r in e) n[r] = new Sc(t, r, e[r]);
    return n;
  }
  var ds = class t {
    constructor(e, n, r) {
      ((this.name = e),
        (this.schema = n),
        (this.spec = r),
        (this.markSet = null),
        (this.groups = r.group ? r.group.split(' ') : []),
        (this.attrs = Gh(e, r.attrs)),
        (this.defaultAttrs = qh(this.attrs)),
        (this.contentMatch = null),
        (this.inlineContent = null),
        (this.isBlock = !(r.inline || e == 'text')),
        (this.isText = e == 'text'));
    }
    get isInline() {
      return !this.isBlock;
    }
    get isTextblock() {
      return this.isBlock && this.inlineContent;
    }
    get isLeaf() {
      return this.contentMatch == Wn.empty;
    }
    get isAtom() {
      return this.isLeaf || !!this.spec.atom;
    }
    isInGroup(e) {
      return this.groups.indexOf(e) > -1;
    }
    get whitespace() {
      return this.spec.whitespace || (this.spec.code ? 'pre' : 'normal');
    }
    hasRequiredAttrs() {
      for (let e in this.attrs) if (this.attrs[e].isRequired) return !0;
      return !1;
    }
    compatibleContent(e) {
      return this == e || this.contentMatch.compatible(e.contentMatch);
    }
    computeAttrs(e) {
      return !e && this.defaultAttrs ? this.defaultAttrs : Yh(this.attrs, e);
    }
    create(e = null, n, r) {
      if (this.isText) throw new Error("NodeType.create can't construct text nodes");
      return new je(this, this.computeAttrs(e), w.from(n), j.setFrom(r));
    }
    createChecked(e = null, n, r) {
      return (
        (n = w.from(n)),
        this.checkContent(n),
        new je(this, this.computeAttrs(e), n, j.setFrom(r))
      );
    }
    createAndFill(e = null, n, r) {
      if (((e = this.computeAttrs(e)), (n = w.from(n)), n.size)) {
        let s = this.contentMatch.fillBefore(n);
        if (!s) return null;
        n = s.append(n);
      }
      let o = this.contentMatch.matchFragment(n),
        i = o && o.fillBefore(w.empty, !0);
      return i ? new je(this, e, n.append(i), j.setFrom(r)) : null;
    }
    validContent(e) {
      let n = this.contentMatch.matchFragment(e);
      if (!n || !n.validEnd) return !1;
      for (let r = 0; r < e.childCount; r++) if (!this.allowsMarks(e.child(r).marks)) return !1;
      return !0;
    }
    checkContent(e) {
      if (!this.validContent(e))
        throw new RangeError(`Invalid content for node ${this.name}: ${e.toString().slice(0, 50)}`);
    }
    checkAttrs(e) {
      Jh(this.attrs, e, 'node', this.name);
    }
    allowsMarkType(e) {
      return this.markSet == null || this.markSet.indexOf(e) > -1;
    }
    allowsMarks(e) {
      if (this.markSet == null) return !0;
      for (let n = 0; n < e.length; n++) if (!this.allowsMarkType(e[n].type)) return !1;
      return !0;
    }
    allowedMarks(e) {
      if (this.markSet == null) return e;
      let n;
      for (let r = 0; r < e.length; r++)
        this.allowsMarkType(e[r].type) ? n && n.push(e[r]) : n || (n = e.slice(0, r));
      return n ? (n.length ? n : j.none) : e;
    }
    static compile(e, n) {
      let r = Object.create(null);
      e.forEach((i, s) => (r[i] = new t(i, n, s)));
      let o = n.spec.topNode || 'doc';
      if (!r[o]) throw new RangeError("Schema is missing its top node type ('" + o + "')");
      if (!r.text) throw new RangeError("Every schema needs a 'text' type");
      for (let i in r.text.attrs)
        throw new RangeError('The text node type should not have attributes');
      return r;
    }
  };
  function Wx(t, e, n) {
    let r = n.split('|');
    return (o) => {
      let i = o === null ? 'null' : typeof o;
      if (r.indexOf(i) < 0)
        throw new RangeError(
          `Expected value of type ${r} for attribute ${e} on type ${t}, got ${i}`
        );
    };
  }
  var Sc = class {
      constructor(e, n, r) {
        ((this.hasDefault = Object.prototype.hasOwnProperty.call(r, 'default')),
          (this.default = r.default),
          (this.validate = typeof r.validate == 'string' ? Wx(e, n, r.validate) : r.validate));
      }
      get isRequired() {
        return !this.hasDefault;
      }
    },
    No = class t {
      constructor(e, n, r, o) {
        ((this.name = e),
          (this.rank = n),
          (this.schema = r),
          (this.spec = o),
          (this.attrs = Gh(e, o.attrs)),
          (this.excluded = null));
        let i = qh(this.attrs);
        this.instance = i ? new j(this, i) : null;
      }
      create(e = null) {
        return !e && this.instance ? this.instance : new j(this, Yh(this.attrs, e));
      }
      static compile(e, n) {
        let r = Object.create(null),
          o = 0;
        return (e.forEach((i, s) => (r[i] = new t(i, o++, n, s))), r);
      }
      removeFromSet(e) {
        for (var n = 0; n < e.length; n++)
          e[n].type == this && ((e = e.slice(0, n).concat(e.slice(n + 1))), n--);
        return e;
      }
      isInSet(e) {
        for (let n = 0; n < e.length; n++) if (e[n].type == this) return e[n];
      }
      checkAttrs(e) {
        Jh(this.attrs, e, 'mark', this.name);
      }
      excludes(e) {
        return this.excluded.indexOf(e) > -1;
      }
    },
    Er = class {
      constructor(e) {
        ((this.linebreakReplacement = null), (this.cached = Object.create(null)));
        let n = (this.spec = {});
        for (let o in e) n[o] = e[o];
        ((n.nodes = mc.from(e.nodes)),
          (n.marks = mc.from(e.marks || {})),
          (this.nodes = ds.compile(this.spec.nodes, this)),
          (this.marks = No.compile(this.spec.marks, this)));
        let r = Object.create(null);
        for (let o in this.nodes) {
          if (o in this.marks) throw new RangeError(o + ' can not be both a node and a mark');
          let i = this.nodes[o],
            s = i.spec.content || '',
            l = i.spec.marks;
          if (
            ((i.contentMatch = r[s] || (r[s] = Wn.parse(s, this.nodes))),
            (i.inlineContent = i.contentMatch.inlineContent),
            i.spec.linebreakReplacement)
          ) {
            if (this.linebreakReplacement) throw new RangeError('Multiple linebreak nodes defined');
            if (!i.isInline || !i.isLeaf)
              throw new RangeError('Linebreak replacement nodes must be inline leaf nodes');
            this.linebreakReplacement = i;
          }
          i.markSet =
            l == '_' ? null : l ? Oh(this, l.split(' ')) : l == '' || !i.inlineContent ? [] : null;
        }
        for (let o in this.marks) {
          let i = this.marks[o],
            s = i.spec.excludes;
          i.excluded = s == null ? [i] : s == '' ? [] : Oh(this, s.split(' '));
        }
        ((this.nodeFromJSON = (o) => je.fromJSON(this, o)),
          (this.markFromJSON = (o) => j.fromJSON(this, o)),
          (this.topNodeType = this.nodes[this.spec.topNode || 'doc']),
          (this.cached.wrappings = Object.create(null)));
      }
      node(e, n = null, r, o) {
        if (typeof e == 'string') e = this.nodeType(e);
        else if (e instanceof ds) {
          if (e.schema != this)
            throw new RangeError('Node type from different schema used (' + e.name + ')');
        } else throw new RangeError('Invalid node type: ' + e);
        return e.createChecked(n, r, o);
      }
      text(e, n) {
        let r = this.nodes.text;
        return new xc(r, r.defaultAttrs, e, j.setFrom(n));
      }
      mark(e, n) {
        return (typeof e == 'string' && (e = this.marks[e]), e.create(n));
      }
      nodeType(e) {
        let n = this.nodes[e];
        if (!n) throw new RangeError('Unknown node type: ' + e);
        return n;
      }
    };
  function Oh(t, e) {
    let n = [];
    for (let r = 0; r < e.length; r++) {
      let o = e[r],
        i = t.marks[o],
        s = i;
      if (i) n.push(i);
      else
        for (let l in t.marks) {
          let a = t.marks[l];
          (o == '_' || (a.spec.group && a.spec.group.split(' ').indexOf(o) > -1)) &&
            n.push((s = a));
        }
      if (!s) throw new SyntaxError("Unknown mark type: '" + e[r] + "'");
    }
    return n;
  }
  function jx(t) {
    return t.tag != null;
  }
  function Kx(t) {
    return t.style != null;
  }
  var St = class t {
      constructor(e, n) {
        ((this.schema = e), (this.rules = n), (this.tags = []), (this.styles = []));
        let r = (this.matchedStyles = []);
        (n.forEach((o) => {
          if (jx(o)) this.tags.push(o);
          else if (Kx(o)) {
            let i = /[^=]*/.exec(o.style)[0];
            (r.indexOf(i) < 0 && r.push(i), this.styles.push(o));
          }
        }),
          (this.normalizeLists = !this.tags.some((o) => {
            if (!/^(ul|ol)\b/.test(o.tag) || !o.node) return !1;
            let i = e.nodes[o.node];
            return i.contentMatch.matchType(i);
          })));
      }
      parse(e, n = {}) {
        let r = new us(this, n, !1);
        return (r.addAll(e, j.none, n.from, n.to), r.finish());
      }
      parseSlice(e, n = {}) {
        let r = new us(this, n, !0);
        return (r.addAll(e, j.none, n.from, n.to), C.maxOpen(r.finish()));
      }
      matchTag(e, n, r) {
        for (let o = r ? this.tags.indexOf(r) + 1 : 0; o < this.tags.length; o++) {
          let i = this.tags[o];
          if (
            Jx(e, i.tag) &&
            (i.namespace === void 0 || e.namespaceURI == i.namespace) &&
            (!i.context || n.matchesContext(i.context))
          ) {
            if (i.getAttrs) {
              let s = i.getAttrs(e);
              if (s === !1) continue;
              i.attrs = s || void 0;
            }
            return i;
          }
        }
      }
      matchStyle(e, n, r, o) {
        for (let i = o ? this.styles.indexOf(o) + 1 : 0; i < this.styles.length; i++) {
          let s = this.styles[i],
            l = s.style;
          if (
            !(
              l.indexOf(e) != 0 ||
              (s.context && !r.matchesContext(s.context)) ||
              (l.length > e.length && (l.charCodeAt(e.length) != 61 || l.slice(e.length + 1) != n))
            )
          ) {
            if (s.getAttrs) {
              let a = s.getAttrs(n);
              if (a === !1) continue;
              s.attrs = a || void 0;
            }
            return s;
          }
        }
      }
      static schemaRules(e) {
        let n = [];
        function r(o) {
          let i = o.priority == null ? 50 : o.priority,
            s = 0;
          for (; s < n.length; s++) {
            let l = n[s];
            if ((l.priority == null ? 50 : l.priority) < i) break;
          }
          n.splice(s, 0, o);
        }
        for (let o in e.marks) {
          let i = e.marks[o].spec.parseDOM;
          i &&
            i.forEach((s) => {
              (r((s = Rh(s))), s.mark || s.ignore || s.clearMark || (s.mark = o));
            });
        }
        for (let o in e.nodes) {
          let i = e.nodes[o].spec.parseDOM;
          i &&
            i.forEach((s) => {
              (r((s = Rh(s))), s.node || s.ignore || s.mark || (s.node = o));
            });
        }
        return n;
      }
      static fromSchema(e) {
        return e.cached.domParser || (e.cached.domParser = new t(e, t.schemaRules(e)));
      }
    },
    Xh = {
      address: !0,
      article: !0,
      aside: !0,
      blockquote: !0,
      canvas: !0,
      dd: !0,
      div: !0,
      dl: !0,
      fieldset: !0,
      figcaption: !0,
      figure: !0,
      footer: !0,
      form: !0,
      h1: !0,
      h2: !0,
      h3: !0,
      h4: !0,
      h5: !0,
      h6: !0,
      header: !0,
      hgroup: !0,
      hr: !0,
      li: !0,
      noscript: !0,
      ol: !0,
      output: !0,
      p: !0,
      pre: !0,
      section: !0,
      table: !0,
      tfoot: !0,
      ul: !0,
    },
    qx = { head: !0, noscript: !0, object: !0, script: !0, style: !0, title: !0 },
    Qh = { ol: !0, ul: !0 },
    Io = 1,
    Cc = 2,
    Ao = 4;
  function Dh(t, e, n) {
    return e != null
      ? (e ? Io : 0) | (e === 'full' ? Cc : 0)
      : t && t.whitespace == 'pre'
        ? Io | Cc
        : n & ~Ao;
  }
  var vr = class {
      constructor(e, n, r, o, i, s) {
        ((this.type = e),
          (this.attrs = n),
          (this.marks = r),
          (this.solid = o),
          (this.options = s),
          (this.content = []),
          (this.activeMarks = j.none),
          (this.match = i || (s & Ao ? null : e.contentMatch)));
      }
      findWrapping(e) {
        if (!this.match) {
          if (!this.type) return [];
          let n = this.type.contentMatch.fillBefore(w.from(e));
          if (n) this.match = this.type.contentMatch.matchFragment(n);
          else {
            let r = this.type.contentMatch,
              o;
            return (o = r.findWrapping(e.type)) ? ((this.match = r), o) : null;
          }
        }
        return this.match.findWrapping(e.type);
      }
      finish(e) {
        if (!(this.options & Io)) {
          let r = this.content[this.content.length - 1],
            o;
          if (r && r.isText && (o = /[ \t\r\n\u000c]+$/.exec(r.text))) {
            let i = r;
            r.text.length == o[0].length
              ? this.content.pop()
              : (this.content[this.content.length - 1] = i.withText(
                  i.text.slice(0, i.text.length - o[0].length)
                ));
          }
        }
        let n = w.from(this.content);
        return (
          !e && this.match && (n = n.append(this.match.fillBefore(w.empty, !0))),
          this.type ? this.type.create(this.attrs, n, this.marks) : n
        );
      }
      inlineContext(e) {
        return this.type
          ? this.type.inlineContent
          : this.content.length
            ? this.content[0].isInline
            : e.parentNode && !Xh.hasOwnProperty(e.parentNode.nodeName.toLowerCase());
      }
    },
    us = class {
      constructor(e, n, r) {
        ((this.parser = e),
          (this.options = n),
          (this.isOpen = r),
          (this.open = 0),
          (this.localPreserveWS = !1));
        let o = n.topNode,
          i,
          s = Dh(null, n.preserveWhitespace, 0) | (r ? Ao : 0);
        (o
          ? (i = new vr(o.type, o.attrs, j.none, !0, n.topMatch || o.type.contentMatch, s))
          : r
            ? (i = new vr(null, null, j.none, !0, null, s))
            : (i = new vr(e.schema.topNodeType, null, j.none, !0, null, s)),
          (this.nodes = [i]),
          (this.find = n.findPositions),
          (this.needsBlock = !1));
      }
      get top() {
        return this.nodes[this.open];
      }
      addDOM(e, n) {
        e.nodeType == 3 ? this.addTextNode(e, n) : e.nodeType == 1 && this.addElement(e, n);
      }
      addTextNode(e, n) {
        let r = e.nodeValue,
          o = this.top,
          i = o.options & Cc ? 'full' : this.localPreserveWS || (o.options & Io) > 0,
          { schema: s } = this.parser;
        if (i === 'full' || o.inlineContext(e) || /[^ \t\r\n\u000c]/.test(r)) {
          if (i)
            if (i === 'full')
              r = r.replace(
                /\r\n?/g,
                `
`
              );
            else if (
              s.linebreakReplacement &&
              /[\r\n]/.test(r) &&
              this.top.findWrapping(s.linebreakReplacement.create())
            ) {
              let l = r.split(/\r?\n|\r/);
              for (let a = 0; a < l.length; a++)
                (a && this.insertNode(s.linebreakReplacement.create(), n, !0),
                  l[a] && this.insertNode(s.text(l[a]), n, !/\S/.test(l[a])));
              r = '';
            } else r = r.replace(/\r?\n|\r/g, ' ');
          else if (
            ((r = r.replace(/[ \t\r\n\u000c]+/g, ' ')),
            /^[ \t\r\n\u000c]/.test(r) && this.open == this.nodes.length - 1)
          ) {
            let l = o.content[o.content.length - 1],
              a = e.previousSibling;
            (!l || (a && a.nodeName == 'BR') || (l.isText && /[ \t\r\n\u000c]$/.test(l.text))) &&
              (r = r.slice(1));
          }
          (r && this.insertNode(s.text(r), n, !/\S/.test(r)), this.findInText(e));
        } else this.findInside(e);
      }
      addElement(e, n, r) {
        let o = this.localPreserveWS,
          i = this.top;
        (e.tagName == 'PRE' || /pre/.test(e.style && e.style.whiteSpace)) &&
          (this.localPreserveWS = !0);
        let s = e.nodeName.toLowerCase(),
          l;
        Qh.hasOwnProperty(s) && this.parser.normalizeLists && Yx(e);
        let a =
          (this.options.ruleFromNode && this.options.ruleFromNode(e)) ||
          (l = this.parser.matchTag(e, this, r));
        e: if (a ? a.ignore : qx.hasOwnProperty(s)) (this.findInside(e), this.ignoreFallback(e, n));
        else if (!a || a.skip || a.closeParent) {
          a && a.closeParent
            ? (this.open = Math.max(0, this.open - 1))
            : a && a.skip.nodeType && (e = a.skip);
          let c,
            d = this.needsBlock;
          if (Xh.hasOwnProperty(s))
            (i.content.length &&
              i.content[0].isInline &&
              this.open &&
              (this.open--, (i = this.top)),
              (c = !0),
              i.type || (this.needsBlock = !0));
          else if (!e.firstChild) {
            this.leafFallback(e, n);
            break e;
          }
          let u = a && a.skip ? n : this.readStyles(e, n);
          (u && this.addAll(e, u), c && this.sync(i), (this.needsBlock = d));
        } else {
          let c = this.readStyles(e, n);
          c && this.addElementByRule(e, a, c, a.consuming === !1 ? l : void 0);
        }
        this.localPreserveWS = o;
      }
      leafFallback(e, n) {
        e.nodeName == 'BR' &&
          this.top.type &&
          this.top.type.inlineContent &&
          this.addTextNode(
            e.ownerDocument.createTextNode(`
`),
            n
          );
      }
      ignoreFallback(e, n) {
        e.nodeName == 'BR' &&
          (!this.top.type || !this.top.type.inlineContent) &&
          this.findPlace(this.parser.schema.text('-'), n, !0);
      }
      readStyles(e, n) {
        let r = e.style;
        if (r && r.length)
          for (let o = 0; o < this.parser.matchedStyles.length; o++) {
            let i = this.parser.matchedStyles[o],
              s = r.getPropertyValue(i);
            if (s)
              for (let l = void 0; ; ) {
                let a = this.parser.matchStyle(i, s, this, l);
                if (!a) break;
                if (a.ignore) return null;
                if (
                  (a.clearMark
                    ? (n = n.filter((c) => !a.clearMark(c)))
                    : (n = n.concat(this.parser.schema.marks[a.mark].create(a.attrs))),
                  a.consuming === !1)
                )
                  l = a;
                else break;
              }
          }
        return n;
      }
      addElementByRule(e, n, r, o) {
        let i, s;
        if (n.node)
          if (((s = this.parser.schema.nodes[n.node]), s.isLeaf))
            this.insertNode(s.create(n.attrs), r, e.nodeName == 'BR') || this.leafFallback(e, r);
          else {
            let a = this.enter(s, n.attrs || null, r, n.preserveWhitespace);
            a && ((i = !0), (r = a));
          }
        else {
          let a = this.parser.schema.marks[n.mark];
          r = r.concat(a.create(n.attrs));
        }
        let l = this.top;
        if (s && s.isLeaf) this.findInside(e);
        else if (o) this.addElement(e, r, o);
        else if (n.getContent)
          (this.findInside(e),
            n.getContent(e, this.parser.schema).forEach((a) => this.insertNode(a, r, !1)));
        else {
          let a = e;
          (typeof n.contentElement == 'string'
            ? (a = e.querySelector(n.contentElement))
            : typeof n.contentElement == 'function'
              ? (a = n.contentElement(e))
              : n.contentElement && (a = n.contentElement),
            this.findAround(e, a, !0),
            this.addAll(a, r),
            this.findAround(e, a, !1));
        }
        i && this.sync(l) && this.open--;
      }
      addAll(e, n, r, o) {
        let i = r || 0;
        for (
          let s = r ? e.childNodes[r] : e.firstChild, l = o == null ? null : e.childNodes[o];
          s != l;
          s = s.nextSibling, ++i
        )
          (this.findAtPoint(e, i), this.addDOM(s, n));
        this.findAtPoint(e, i);
      }
      findPlace(e, n, r) {
        let o, i;
        for (let s = this.open, l = 0; s >= 0; s--) {
          let a = this.nodes[s],
            c = a.findWrapping(e);
          if (c && (!o || o.length > c.length + l) && ((o = c), (i = a), !c.length)) break;
          if (a.solid) {
            if (r) break;
            l += 2;
          }
        }
        if (!o) return null;
        this.sync(i);
        for (let s = 0; s < o.length; s++) n = this.enterInner(o[s], null, n, !1);
        return n;
      }
      insertNode(e, n, r) {
        if (e.isInline && this.needsBlock && !this.top.type) {
          let i = this.textblockFromContext();
          i && (n = this.enterInner(i, null, n));
        }
        let o = this.findPlace(e, n, r);
        if (o) {
          this.closeExtra();
          let i = this.top;
          i.match && (i.match = i.match.matchType(e.type));
          let s = j.none;
          for (let l of o.concat(e.marks))
            (i.type ? i.type.allowsMarkType(l.type) : Lh(l.type, e.type)) && (s = l.addToSet(s));
          return (i.content.push(e.mark(s)), !0);
        }
        return !1;
      }
      enter(e, n, r, o) {
        let i = this.findPlace(e.create(n), r, !1);
        return (i && (i = this.enterInner(e, n, r, !0, o)), i);
      }
      enterInner(e, n, r, o = !1, i) {
        this.closeExtra();
        let s = this.top;
        s.match = s.match && s.match.matchType(e);
        let l = Dh(e, i, s.options);
        s.options & Ao && s.content.length == 0 && (l |= Ao);
        let a = j.none;
        return (
          (r = r.filter((c) =>
            (s.type ? s.type.allowsMarkType(c.type) : Lh(c.type, e))
              ? ((a = c.addToSet(a)), !1)
              : !0
          )),
          this.nodes.push(new vr(e, n, a, o, null, l)),
          this.open++,
          r
        );
      }
      closeExtra(e = !1) {
        let n = this.nodes.length - 1;
        if (n > this.open) {
          for (; n > this.open; n--) this.nodes[n - 1].content.push(this.nodes[n].finish(e));
          this.nodes.length = this.open + 1;
        }
      }
      finish() {
        return (
          (this.open = 0),
          this.closeExtra(this.isOpen),
          this.nodes[0].finish(!!(this.isOpen || this.options.topOpen))
        );
      }
      sync(e) {
        for (let n = this.open; n >= 0; n--) {
          if (this.nodes[n] == e) return ((this.open = n), !0);
          this.localPreserveWS && (this.nodes[n].options |= Io);
        }
        return !1;
      }
      get currentPos() {
        this.closeExtra();
        let e = 0;
        for (let n = this.open; n >= 0; n--) {
          let r = this.nodes[n].content;
          for (let o = r.length - 1; o >= 0; o--) e += r[o].nodeSize;
          n && e++;
        }
        return e;
      }
      findAtPoint(e, n) {
        if (this.find)
          for (let r = 0; r < this.find.length; r++)
            this.find[r].node == e &&
              this.find[r].offset == n &&
              (this.find[r].pos = this.currentPos);
      }
      findInside(e) {
        if (this.find)
          for (let n = 0; n < this.find.length; n++)
            this.find[n].pos == null &&
              e.nodeType == 1 &&
              e.contains(this.find[n].node) &&
              (this.find[n].pos = this.currentPos);
      }
      findAround(e, n, r) {
        if (e != n && this.find)
          for (let o = 0; o < this.find.length; o++)
            this.find[o].pos == null &&
              e.nodeType == 1 &&
              e.contains(this.find[o].node) &&
              n.compareDocumentPosition(this.find[o].node) & (r ? 2 : 4) &&
              (this.find[o].pos = this.currentPos);
      }
      findInText(e) {
        if (this.find)
          for (let n = 0; n < this.find.length; n++)
            this.find[n].node == e &&
              (this.find[n].pos = this.currentPos - (e.nodeValue.length - this.find[n].offset));
      }
      matchesContext(e) {
        if (e.indexOf('|') > -1) return e.split(/\s*\|\s*/).some(this.matchesContext, this);
        let n = e.split('/'),
          r = this.options.context,
          o = !this.isOpen && (!r || r.parent.type == this.nodes[0].type),
          i = -(r ? r.depth + 1 : 0) + (o ? 0 : 1),
          s = (l, a) => {
            for (; l >= 0; l--) {
              let c = n[l];
              if (c == '') {
                if (l == n.length - 1 || l == 0) continue;
                for (; a >= i; a--) if (s(l - 1, a)) return !0;
                return !1;
              } else {
                let d =
                  a > 0 || (a == 0 && o)
                    ? this.nodes[a].type
                    : r && a >= i
                      ? r.node(a - i).type
                      : null;
                if (!d || (d.name != c && !d.isInGroup(c))) return !1;
                a--;
              }
            }
            return !0;
          };
        return s(n.length - 1, this.open);
      }
      textblockFromContext() {
        let e = this.options.context;
        if (e)
          for (let n = e.depth; n >= 0; n--) {
            let r = e.node(n).contentMatchAt(e.indexAfter(n)).defaultType;
            if (r && r.isTextblock && r.defaultAttrs) return r;
          }
        for (let n in this.parser.schema.nodes) {
          let r = this.parser.schema.nodes[n];
          if (r.isTextblock && r.defaultAttrs) return r;
        }
      }
    };
  function Yx(t) {
    for (let e = t.firstChild, n = null; e; e = e.nextSibling) {
      let r = e.nodeType == 1 ? e.nodeName.toLowerCase() : null;
      r && Qh.hasOwnProperty(r) && n
        ? (n.appendChild(e), (e = n))
        : r == 'li'
          ? (n = e)
          : r && (n = null);
    }
  }
  function Jx(t, e) {
    return (
      t.matches ||
      t.msMatchesSelector ||
      t.webkitMatchesSelector ||
      t.mozMatchesSelector
    ).call(t, e);
  }
  function Rh(t) {
    let e = {};
    for (let n in t) e[n] = t[n];
    return e;
  }
  function Lh(t, e) {
    let n = e.schema.nodes;
    for (let r in n) {
      let o = n[r];
      if (!o.allowsMarkType(t)) continue;
      let i = [],
        s = (l) => {
          i.push(l);
          for (let a = 0; a < l.edgeCount; a++) {
            let { type: c, next: d } = l.edge(a);
            if (c == e || (i.indexOf(d) < 0 && s(d))) return !0;
          }
        };
      if (s(o.contentMatch)) return !0;
    }
  }
  var Vt = class t {
    constructor(e, n) {
      ((this.nodes = e), (this.marks = n));
    }
    serializeFragment(e, n = {}, r) {
      r || (r = yc(n).createDocumentFragment());
      let o = r,
        i = [];
      return (
        e.forEach((s) => {
          if (i.length || s.marks.length) {
            let l = 0,
              a = 0;
            for (; l < i.length && a < s.marks.length; ) {
              let c = s.marks[a];
              if (!this.marks[c.type.name]) {
                a++;
                continue;
              }
              if (!c.eq(i[l][0]) || c.type.spec.spanning === !1) break;
              (l++, a++);
            }
            for (; l < i.length; ) o = i.pop()[1];
            for (; a < s.marks.length; ) {
              let c = s.marks[a++],
                d = this.serializeMark(c, s.isInline, n);
              d && (i.push([c, o]), o.appendChild(d.dom), (o = d.contentDOM || d.dom));
            }
          }
          o.appendChild(this.serializeNodeInner(s, n));
        }),
        r
      );
    }
    serializeNodeInner(e, n) {
      let { dom: r, contentDOM: o } = ss(yc(n), this.nodes[e.type.name](e), null, e.attrs);
      if (o) {
        if (e.isLeaf) throw new RangeError('Content hole not allowed in a leaf node spec');
        this.serializeFragment(e.content, n, o);
      }
      return r;
    }
    serializeNode(e, n = {}) {
      let r = this.serializeNodeInner(e, n);
      for (let o = e.marks.length - 1; o >= 0; o--) {
        let i = this.serializeMark(e.marks[o], e.isInline, n);
        i && ((i.contentDOM || i.dom).appendChild(r), (r = i.dom));
      }
      return r;
    }
    serializeMark(e, n, r = {}) {
      let o = this.marks[e.type.name];
      return o && ss(yc(r), o(e, n), null, e.attrs);
    }
    static renderSpec(e, n, r = null, o) {
      return ss(e, n, r, o);
    }
    static fromSchema(e) {
      return (
        e.cached.domSerializer ||
        (e.cached.domSerializer = new t(this.nodesFromSchema(e), this.marksFromSchema(e)))
      );
    }
    static nodesFromSchema(e) {
      let n = Ph(e.nodes);
      return (n.text || (n.text = (r) => r.text), n);
    }
    static marksFromSchema(e) {
      return Ph(e.marks);
    }
  };
  function Ph(t) {
    let e = {};
    for (let n in t) {
      let r = t[n].spec.toDOM;
      r && (e[n] = r);
    }
    return e;
  }
  function yc(t) {
    return t.document || window.document;
  }
  var _h = new WeakMap();
  function Gx(t) {
    let e = _h.get(t);
    return (e === void 0 && _h.set(t, (e = Xx(t))), e);
  }
  function Xx(t) {
    let e = null;
    function n(r) {
      if (r && typeof r == 'object')
        if (Array.isArray(r))
          if (typeof r[0] == 'string') (e || (e = []), e.push(r));
          else for (let o = 0; o < r.length; o++) n(r[o]);
        else for (let o in r) n(r[o]);
    }
    return (n(t), e);
  }
  function ss(t, e, n, r) {
    if (typeof e == 'string') return { dom: t.createTextNode(e) };
    if (e.nodeType != null) return { dom: e };
    if (e.dom && e.dom.nodeType != null) return e;
    let o = e[0],
      i;
    if (typeof o != 'string') throw new RangeError('Invalid array passed to renderSpec');
    if (r && (i = Gx(r)) && i.indexOf(e) > -1)
      throw new RangeError(
        'Using an array from an attribute object as a DOM spec. This may be an attempted cross site scripting attack.'
      );
    let s = o.indexOf(' ');
    s > 0 && ((n = o.slice(0, s)), (o = o.slice(s + 1)));
    let l,
      a = n ? t.createElementNS(n, o) : t.createElement(o),
      c = e[1],
      d = 1;
    if (c && typeof c == 'object' && c.nodeType == null && !Array.isArray(c)) {
      d = 2;
      for (let u in c)
        if (c[u] != null) {
          let f = u.indexOf(' ');
          f > 0
            ? a.setAttributeNS(u.slice(0, f), u.slice(f + 1), c[u])
            : u == 'style' && a.style
              ? (a.style.cssText = c[u])
              : a.setAttribute(u, c[u]);
        }
    }
    for (let u = d; u < e.length; u++) {
      let f = e[u];
      if (f === 0) {
        if (u < e.length - 1 || u > d)
          throw new RangeError('Content hole must be the only child of its parent node');
        return { dom: a, contentDOM: a };
      } else {
        let { dom: h, contentDOM: p } = ss(t, f, n, r);
        if ((a.appendChild(h), p)) {
          if (l) throw new RangeError('Multiple content holes');
          l = p;
        }
      }
    }
    return { dom: a, contentDOM: l };
  }
  var tp = 65535,
    np = Math.pow(2, 16);
  function Zx(t, e) {
    return t + e * np;
  }
  function Zh(t) {
    return t & tp;
  }
  function ek(t) {
    return (t - (t & tp)) / np;
  }
  var rp = 1,
    op = 2,
    fs = 4,
    ip = 8,
    Ro = class {
      constructor(e, n, r) {
        ((this.pos = e), (this.delInfo = n), (this.recover = r));
      }
      get deleted() {
        return (this.delInfo & ip) > 0;
      }
      get deletedBefore() {
        return (this.delInfo & (rp | fs)) > 0;
      }
      get deletedAfter() {
        return (this.delInfo & (op | fs)) > 0;
      }
      get deletedAcross() {
        return (this.delInfo & fs) > 0;
      }
    },
    Wt = class t {
      constructor(e, n = !1) {
        if (((this.ranges = e), (this.inverted = n), !e.length && t.empty)) return t.empty;
      }
      recover(e) {
        let n = 0,
          r = Zh(e);
        if (!this.inverted)
          for (let o = 0; o < r; o++) n += this.ranges[o * 3 + 2] - this.ranges[o * 3 + 1];
        return this.ranges[r * 3] + n + ek(e);
      }
      mapResult(e, n = 1) {
        return this._map(e, n, !1);
      }
      map(e, n = 1) {
        return this._map(e, n, !0);
      }
      _map(e, n, r) {
        let o = 0,
          i = this.inverted ? 2 : 1,
          s = this.inverted ? 1 : 2;
        for (let l = 0; l < this.ranges.length; l += 3) {
          let a = this.ranges[l] - (this.inverted ? o : 0);
          if (a > e) break;
          let c = this.ranges[l + i],
            d = this.ranges[l + s],
            u = a + c;
          if (e <= u) {
            let f = c ? (e == a ? -1 : e == u ? 1 : n) : n,
              h = a + o + (f < 0 ? 0 : d);
            if (r) return h;
            let p = e == (n < 0 ? a : u) ? null : Zx(l / 3, e - a),
              m = e == a ? op : e == u ? rp : fs;
            return ((n < 0 ? e != a : e != u) && (m |= ip), new Ro(h, m, p));
          }
          o += d - c;
        }
        return r ? e + o : new Ro(e + o, 0, null);
      }
      touches(e, n) {
        let r = 0,
          o = Zh(n),
          i = this.inverted ? 2 : 1,
          s = this.inverted ? 1 : 2;
        for (let l = 0; l < this.ranges.length; l += 3) {
          let a = this.ranges[l] - (this.inverted ? r : 0);
          if (a > e) break;
          let c = this.ranges[l + i],
            d = a + c;
          if (e <= d && l == o * 3) return !0;
          r += this.ranges[l + s] - c;
        }
        return !1;
      }
      forEach(e) {
        let n = this.inverted ? 2 : 1,
          r = this.inverted ? 1 : 2;
        for (let o = 0, i = 0; o < this.ranges.length; o += 3) {
          let s = this.ranges[o],
            l = s - (this.inverted ? i : 0),
            a = s + (this.inverted ? 0 : i),
            c = this.ranges[o + n],
            d = this.ranges[o + r];
          (e(l, l + c, a, a + d), (i += d - c));
        }
      }
      invert() {
        return new t(this.ranges, !this.inverted);
      }
      toString() {
        return (this.inverted ? '-' : '') + JSON.stringify(this.ranges);
      }
      static offset(e) {
        return e == 0 ? t.empty : new t(e < 0 ? [0, -e, 0] : [0, 0, e]);
      }
    };
  Wt.empty = new Wt([]);
  var Lo = class t {
      constructor(e, n, r = 0, o = e ? e.length : 0) {
        ((this.mirror = n),
          (this.from = r),
          (this.to = o),
          (this._maps = e || []),
          (this.ownData = !(e || n)));
      }
      get maps() {
        return this._maps;
      }
      slice(e = 0, n = this.maps.length) {
        return new t(this._maps, this.mirror, e, n);
      }
      appendMap(e, n) {
        (this.ownData ||
          ((this._maps = this._maps.slice()),
          (this.mirror = this.mirror && this.mirror.slice()),
          (this.ownData = !0)),
          (this.to = this._maps.push(e)),
          n != null && this.setMirror(this._maps.length - 1, n));
      }
      appendMapping(e) {
        for (let n = 0, r = this._maps.length; n < e._maps.length; n++) {
          let o = e.getMirror(n);
          this.appendMap(e._maps[n], o != null && o < n ? r + o : void 0);
        }
      }
      getMirror(e) {
        if (this.mirror) {
          for (let n = 0; n < this.mirror.length; n++)
            if (this.mirror[n] == e) return this.mirror[n + (n % 2 ? -1 : 1)];
        }
      }
      setMirror(e, n) {
        (this.mirror || (this.mirror = []), this.mirror.push(e, n));
      }
      appendMappingInverted(e) {
        for (let n = e.maps.length - 1, r = this._maps.length + e._maps.length; n >= 0; n--) {
          let o = e.getMirror(n);
          this.appendMap(e._maps[n].invert(), o != null && o > n ? r - o - 1 : void 0);
        }
      }
      invert() {
        let e = new t();
        return (e.appendMappingInverted(this), e);
      }
      map(e, n = 1) {
        if (this.mirror) return this._map(e, n, !0);
        for (let r = this.from; r < this.to; r++) e = this._maps[r].map(e, n);
        return e;
      }
      mapResult(e, n = 1) {
        return this._map(e, n, !1);
      }
      _map(e, n, r) {
        let o = 0;
        for (let i = this.from; i < this.to; i++) {
          let s = this._maps[i],
            l = s.mapResult(e, n);
          if (l.recover != null) {
            let a = this.getMirror(i);
            if (a != null && a > i && a < this.to) {
              ((i = a), (e = this._maps[a].recover(l.recover)));
              continue;
            }
          }
          ((o |= l.delInfo), (e = l.pos));
        }
        return r ? e : new Ro(e, o, null);
      }
    },
    Mc = Object.create(null),
    be = class {
      getMap() {
        return Wt.empty;
      }
      merge(e) {
        return null;
      }
      static fromJSON(e, n) {
        if (!n || !n.stepType) throw new RangeError('Invalid input for Step.fromJSON');
        let r = Mc[n.stepType];
        if (!r) throw new RangeError(`No step type ${n.stepType} defined`);
        return r.fromJSON(e, n);
      }
      static jsonID(e, n) {
        if (e in Mc) throw new RangeError('Duplicate use of step JSON ID ' + e);
        return ((Mc[e] = n), (n.prototype.jsonID = e), n);
      }
    },
    ke = class t {
      constructor(e, n) {
        ((this.doc = e), (this.failed = n));
      }
      static ok(e) {
        return new t(e, null);
      }
      static fail(e) {
        return new t(null, e);
      }
      static fromReplace(e, n, r, o) {
        try {
          return t.ok(e.replace(n, r, o));
        } catch (i) {
          if (i instanceof Fn) return t.fail(i.message);
          throw i;
        }
      }
    };
  function Nc(t, e, n) {
    let r = [];
    for (let o = 0; o < t.childCount; o++) {
      let i = t.child(o);
      (i.content.size && (i = i.copy(Nc(i.content, e, i))),
        i.isInline && (i = e(i, n, o)),
        r.push(i));
    }
    return w.fromArray(r);
  }
  var Po = class t extends be {
    constructor(e, n, r) {
      (super(), (this.from = e), (this.to = n), (this.mark = r));
    }
    apply(e) {
      let n = e.slice(this.from, this.to),
        r = e.resolve(this.from),
        o = r.node(r.sharedDepth(this.to)),
        i = new C(
          Nc(
            n.content,
            (s, l) =>
              !s.isAtom || !l.type.allowsMarkType(this.mark.type)
                ? s
                : s.mark(this.mark.addToSet(s.marks)),
            o
          ),
          n.openStart,
          n.openEnd
        );
      return ke.fromReplace(e, this.from, this.to, i);
    }
    invert() {
      return new jt(this.from, this.to, this.mark);
    }
    map(e) {
      let n = e.mapResult(this.from, 1),
        r = e.mapResult(this.to, -1);
      return (n.deleted && r.deleted) || n.pos >= r.pos ? null : new t(n.pos, r.pos, this.mark);
    }
    merge(e) {
      return e instanceof t && e.mark.eq(this.mark) && this.from <= e.to && this.to >= e.from
        ? new t(Math.min(this.from, e.from), Math.max(this.to, e.to), this.mark)
        : null;
    }
    toJSON() {
      return { stepType: 'addMark', mark: this.mark.toJSON(), from: this.from, to: this.to };
    }
    static fromJSON(e, n) {
      if (typeof n.from != 'number' || typeof n.to != 'number')
        throw new RangeError('Invalid input for AddMarkStep.fromJSON');
      return new t(n.from, n.to, e.markFromJSON(n.mark));
    }
  };
  be.jsonID('addMark', Po);
  var jt = class t extends be {
    constructor(e, n, r) {
      (super(), (this.from = e), (this.to = n), (this.mark = r));
    }
    apply(e) {
      let n = e.slice(this.from, this.to),
        r = new C(
          Nc(n.content, (o) => o.mark(this.mark.removeFromSet(o.marks)), e),
          n.openStart,
          n.openEnd
        );
      return ke.fromReplace(e, this.from, this.to, r);
    }
    invert() {
      return new Po(this.from, this.to, this.mark);
    }
    map(e) {
      let n = e.mapResult(this.from, 1),
        r = e.mapResult(this.to, -1);
      return (n.deleted && r.deleted) || n.pos >= r.pos ? null : new t(n.pos, r.pos, this.mark);
    }
    merge(e) {
      return e instanceof t && e.mark.eq(this.mark) && this.from <= e.to && this.to >= e.from
        ? new t(Math.min(this.from, e.from), Math.max(this.to, e.to), this.mark)
        : null;
    }
    toJSON() {
      return { stepType: 'removeMark', mark: this.mark.toJSON(), from: this.from, to: this.to };
    }
    static fromJSON(e, n) {
      if (typeof n.from != 'number' || typeof n.to != 'number')
        throw new RangeError('Invalid input for RemoveMarkStep.fromJSON');
      return new t(n.from, n.to, e.markFromJSON(n.mark));
    }
  };
  be.jsonID('removeMark', jt);
  var _o = class t extends be {
    constructor(e, n) {
      (super(), (this.pos = e), (this.mark = n));
    }
    apply(e) {
      let n = e.nodeAt(this.pos);
      if (!n) return ke.fail("No node at mark step's position");
      let r = n.type.create(n.attrs, null, this.mark.addToSet(n.marks));
      return ke.fromReplace(e, this.pos, this.pos + 1, new C(w.from(r), 0, n.isLeaf ? 0 : 1));
    }
    invert(e) {
      let n = e.nodeAt(this.pos);
      if (n) {
        let r = this.mark.addToSet(n.marks);
        if (r.length == n.marks.length) {
          for (let o = 0; o < n.marks.length; o++)
            if (!n.marks[o].isInSet(r)) return new t(this.pos, n.marks[o]);
          return new t(this.pos, this.mark);
        }
      }
      return new Ar(this.pos, this.mark);
    }
    map(e) {
      let n = e.mapResult(this.pos, 1);
      return n.deletedAfter ? null : new t(n.pos, this.mark);
    }
    toJSON() {
      return { stepType: 'addNodeMark', pos: this.pos, mark: this.mark.toJSON() };
    }
    static fromJSON(e, n) {
      if (typeof n.pos != 'number')
        throw new RangeError('Invalid input for AddNodeMarkStep.fromJSON');
      return new t(n.pos, e.markFromJSON(n.mark));
    }
  };
  be.jsonID('addNodeMark', _o);
  var Ar = class t extends be {
    constructor(e, n) {
      (super(), (this.pos = e), (this.mark = n));
    }
    apply(e) {
      let n = e.nodeAt(this.pos);
      if (!n) return ke.fail("No node at mark step's position");
      let r = n.type.create(n.attrs, null, this.mark.removeFromSet(n.marks));
      return ke.fromReplace(e, this.pos, this.pos + 1, new C(w.from(r), 0, n.isLeaf ? 0 : 1));
    }
    invert(e) {
      let n = e.nodeAt(this.pos);
      return !n || !this.mark.isInSet(n.marks) ? this : new _o(this.pos, this.mark);
    }
    map(e) {
      let n = e.mapResult(this.pos, 1);
      return n.deletedAfter ? null : new t(n.pos, this.mark);
    }
    toJSON() {
      return { stepType: 'removeNodeMark', pos: this.pos, mark: this.mark.toJSON() };
    }
    static fromJSON(e, n) {
      if (typeof n.pos != 'number')
        throw new RangeError('Invalid input for RemoveNodeMarkStep.fromJSON');
      return new t(n.pos, e.markFromJSON(n.mark));
    }
  };
  be.jsonID('removeNodeMark', Ar);
  var Ie = class t extends be {
    constructor(e, n, r, o = !1) {
      (super(), (this.from = e), (this.to = n), (this.slice = r), (this.structure = o));
    }
    apply(e) {
      return this.structure && Ec(e, this.from, this.to)
        ? ke.fail('Structure replace would overwrite content')
        : ke.fromReplace(e, this.from, this.to, this.slice);
    }
    getMap() {
      return new Wt([this.from, this.to - this.from, this.slice.size]);
    }
    invert(e) {
      return new t(this.from, this.from + this.slice.size, e.slice(this.from, this.to));
    }
    map(e) {
      let n = e.mapResult(this.from, 1),
        r = e.mapResult(this.to, -1);
      return n.deletedAcross && r.deletedAcross
        ? null
        : new t(n.pos, Math.max(n.pos, r.pos), this.slice, this.structure);
    }
    merge(e) {
      if (!(e instanceof t) || e.structure || this.structure) return null;
      if (this.from + this.slice.size == e.from && !this.slice.openEnd && !e.slice.openStart) {
        let n =
          this.slice.size + e.slice.size == 0
            ? C.empty
            : new C(
                this.slice.content.append(e.slice.content),
                this.slice.openStart,
                e.slice.openEnd
              );
        return new t(this.from, this.to + (e.to - e.from), n, this.structure);
      } else if (e.to == this.from && !this.slice.openStart && !e.slice.openEnd) {
        let n =
          this.slice.size + e.slice.size == 0
            ? C.empty
            : new C(
                e.slice.content.append(this.slice.content),
                e.slice.openStart,
                this.slice.openEnd
              );
        return new t(e.from, this.to, n, this.structure);
      } else return null;
    }
    toJSON() {
      let e = { stepType: 'replace', from: this.from, to: this.to };
      return (
        this.slice.size && (e.slice = this.slice.toJSON()),
        this.structure && (e.structure = !0),
        e
      );
    }
    static fromJSON(e, n) {
      if (typeof n.from != 'number' || typeof n.to != 'number')
        throw new RangeError('Invalid input for ReplaceStep.fromJSON');
      return new t(n.from, n.to, C.fromJSON(e, n.slice), !!n.structure);
    }
  };
  be.jsonID('replace', Ie);
  var ae = class t extends be {
    constructor(e, n, r, o, i, s, l = !1) {
      (super(),
        (this.from = e),
        (this.to = n),
        (this.gapFrom = r),
        (this.gapTo = o),
        (this.slice = i),
        (this.insert = s),
        (this.structure = l));
    }
    apply(e) {
      if (this.structure && (Ec(e, this.from, this.gapFrom) || Ec(e, this.gapTo, this.to)))
        return ke.fail('Structure gap-replace would overwrite content');
      let n = e.slice(this.gapFrom, this.gapTo);
      if (n.openStart || n.openEnd) return ke.fail('Gap is not a flat range');
      let r = this.slice.insertAt(this.insert, n.content);
      return r ? ke.fromReplace(e, this.from, this.to, r) : ke.fail('Content does not fit in gap');
    }
    getMap() {
      return new Wt([
        this.from,
        this.gapFrom - this.from,
        this.insert,
        this.gapTo,
        this.to - this.gapTo,
        this.slice.size - this.insert,
      ]);
    }
    invert(e) {
      let n = this.gapTo - this.gapFrom;
      return new t(
        this.from,
        this.from + this.slice.size + n,
        this.from + this.insert,
        this.from + this.insert + n,
        e.slice(this.from, this.to).removeBetween(this.gapFrom - this.from, this.gapTo - this.from),
        this.gapFrom - this.from,
        this.structure
      );
    }
    map(e) {
      let n = e.mapResult(this.from, 1),
        r = e.mapResult(this.to, -1),
        o = this.from == this.gapFrom ? n.pos : e.map(this.gapFrom, -1),
        i = this.to == this.gapTo ? r.pos : e.map(this.gapTo, 1);
      return (n.deletedAcross && r.deletedAcross) || o < n.pos || i > r.pos
        ? null
        : new t(n.pos, r.pos, o, i, this.slice, this.insert, this.structure);
    }
    toJSON() {
      let e = {
        stepType: 'replaceAround',
        from: this.from,
        to: this.to,
        gapFrom: this.gapFrom,
        gapTo: this.gapTo,
        insert: this.insert,
      };
      return (
        this.slice.size && (e.slice = this.slice.toJSON()),
        this.structure && (e.structure = !0),
        e
      );
    }
    static fromJSON(e, n) {
      if (
        typeof n.from != 'number' ||
        typeof n.to != 'number' ||
        typeof n.gapFrom != 'number' ||
        typeof n.gapTo != 'number' ||
        typeof n.insert != 'number'
      )
        throw new RangeError('Invalid input for ReplaceAroundStep.fromJSON');
      return new t(
        n.from,
        n.to,
        n.gapFrom,
        n.gapTo,
        C.fromJSON(e, n.slice),
        n.insert,
        !!n.structure
      );
    }
  };
  be.jsonID('replaceAround', ae);
  function Ec(t, e, n) {
    let r = t.resolve(e),
      o = n - e,
      i = r.depth;
    for (; o > 0 && i > 0 && r.indexAfter(i) == r.node(i).childCount; ) (i--, o--);
    if (o > 0) {
      let s = r.node(i).maybeChild(r.indexAfter(i));
      for (; o > 0; ) {
        if (!s || s.isLeaf) return !0;
        ((s = s.firstChild), o--);
      }
    }
    return !1;
  }
  function tk(t, e, n, r) {
    let o = [],
      i = [],
      s,
      l;
    (t.doc.nodesBetween(e, n, (a, c, d) => {
      if (!a.isInline) return;
      let u = a.marks;
      if (!r.isInSet(u) && d.type.allowsMarkType(r.type)) {
        let f = Math.max(c, e),
          h = Math.min(c + a.nodeSize, n),
          p = r.addToSet(u);
        for (let m = 0; m < u.length; m++)
          u[m].isInSet(p) ||
            (s && s.to == f && s.mark.eq(u[m]) ? (s.to = h) : o.push((s = new jt(f, h, u[m]))));
        l && l.to == f ? (l.to = h) : i.push((l = new Po(f, h, r)));
      }
    }),
      o.forEach((a) => t.step(a)),
      i.forEach((a) => t.step(a)));
  }
  function nk(t, e, n, r) {
    let o = [],
      i = 0;
    (t.doc.nodesBetween(e, n, (s, l) => {
      if (!s.isInline) return;
      i++;
      let a = null;
      if (r instanceof No) {
        let c = s.marks,
          d;
        for (; (d = r.isInSet(c)); ) ((a || (a = [])).push(d), (c = d.removeFromSet(c)));
      } else r ? r.isInSet(s.marks) && (a = [r]) : (a = s.marks);
      if (a && a.length) {
        let c = Math.min(l + s.nodeSize, n);
        for (let d = 0; d < a.length; d++) {
          let u = a[d],
            f;
          for (let h = 0; h < o.length; h++) {
            let p = o[h];
            p.step == i - 1 && u.eq(o[h].style) && (f = p);
          }
          f
            ? ((f.to = c), (f.step = i))
            : o.push({ style: u, from: Math.max(l, e), to: c, step: i });
        }
      }
    }),
      o.forEach((s) => t.step(new jt(s.from, s.to, s.style))));
  }
  function Ic(t, e, n, r = n.contentMatch, o = !0) {
    let i = t.doc.nodeAt(e),
      s = [],
      l = e + 1;
    for (let a = 0; a < i.childCount; a++) {
      let c = i.child(a),
        d = l + c.nodeSize,
        u = r.matchType(c.type);
      if (!u) s.push(new Ie(l, d, C.empty));
      else {
        r = u;
        for (let f = 0; f < c.marks.length; f++)
          n.allowsMarkType(c.marks[f].type) || t.step(new jt(l, d, c.marks[f]));
        if (o && c.isText && n.whitespace != 'pre') {
          let f,
            h = /\r?\n|\r/g,
            p;
          for (; (f = h.exec(c.text)); )
            (p || (p = new C(w.from(n.schema.text(' ', n.allowedMarks(c.marks))), 0, 0)),
              s.push(new Ie(l + f.index, l + f.index + f[0].length, p)));
        }
      }
      l = d;
    }
    if (!r.validEnd) {
      let a = r.fillBefore(w.empty, !0);
      t.replace(l, l, new C(a, 0, 0));
    }
    for (let a = s.length - 1; a >= 0; a--) t.step(s[a]);
  }
  function rk(t, e, n) {
    return (e == 0 || t.canReplace(e, t.childCount)) && (n == t.childCount || t.canReplace(0, n));
  }
  function Kt(t) {
    let n = t.parent.content.cutByIndex(t.startIndex, t.endIndex);
    for (let r = t.depth, o = 0, i = 0; ; --r) {
      let s = t.$from.node(r),
        l = t.$from.index(r) + o,
        a = t.$to.indexAfter(r) - i;
      if (r < t.depth && s.canReplace(l, a, n)) return r;
      if (r == 0 || s.type.spec.isolating || !rk(s, l, a)) break;
      (l && (o = 1), a < s.childCount && (i = 1));
    }
    return null;
  }
  function ok(t, e, n) {
    let { $from: r, $to: o, depth: i } = e,
      s = r.before(i + 1),
      l = o.after(i + 1),
      a = s,
      c = l,
      d = w.empty,
      u = 0;
    for (let p = i, m = !1; p > n; p--)
      m || r.index(p) > 0 ? ((m = !0), (d = w.from(r.node(p).copy(d))), u++) : a--;
    let f = w.empty,
      h = 0;
    for (let p = i, m = !1; p > n; p--)
      m || o.after(p + 1) < o.end(p) ? ((m = !0), (f = w.from(o.node(p).copy(f))), h++) : c++;
    t.step(new ae(a, c, s, l, new C(d.append(f), u, h), d.size - u, !0));
  }
  function Ir(t, e, n = null, r = t) {
    let o = ik(t, e),
      i = o && sk(r, e);
    return i ? o.map(ep).concat({ type: e, attrs: n }).concat(i.map(ep)) : null;
  }
  function ep(t) {
    return { type: t, attrs: null };
  }
  function ik(t, e) {
    let { parent: n, startIndex: r, endIndex: o } = t,
      i = n.contentMatchAt(r).findWrapping(e);
    if (!i) return null;
    let s = i.length ? i[0] : e;
    return n.canReplaceWith(r, o, s) ? i : null;
  }
  function sk(t, e) {
    let { parent: n, startIndex: r, endIndex: o } = t,
      i = n.child(r),
      s = e.contentMatch.findWrapping(i.type);
    if (!s) return null;
    let a = (s.length ? s[s.length - 1] : e).contentMatch;
    for (let c = r; a && c < o; c++) a = a.matchType(n.child(c).type);
    return !a || !a.validEnd ? null : s;
  }
  function lk(t, e, n) {
    let r = w.empty;
    for (let s = n.length - 1; s >= 0; s--) {
      if (r.size) {
        let l = n[s].type.contentMatch.matchFragment(r);
        if (!l || !l.validEnd)
          throw new RangeError(
            'Wrapper type given to Transform.wrap does not form valid content of its parent wrapper'
          );
      }
      r = w.from(n[s].type.create(n[s].attrs, r));
    }
    let o = e.start,
      i = e.end;
    t.step(new ae(o, i, o, i, new C(r, 0, 0), n.length, !0));
  }
  function ak(t, e, n, r, o) {
    if (!r.isTextblock) throw new RangeError('Type given to setBlockType should be a textblock');
    let i = t.steps.length;
    t.doc.nodesBetween(e, n, (s, l) => {
      let a = typeof o == 'function' ? o(s) : o;
      if (s.isTextblock && !s.hasMarkup(r, a) && ck(t.doc, t.mapping.slice(i).map(l), r)) {
        let c = null;
        if (r.schema.linebreakReplacement) {
          let h = r.whitespace == 'pre',
            p = !!r.contentMatch.matchType(r.schema.linebreakReplacement);
          h && !p ? (c = !1) : !h && p && (c = !0);
        }
        (c === !1 && lp(t, s, l, i), Ic(t, t.mapping.slice(i).map(l, 1), r, void 0, c === null));
        let d = t.mapping.slice(i),
          u = d.map(l, 1),
          f = d.map(l + s.nodeSize, 1);
        return (
          t.step(
            new ae(u, f, u + 1, f - 1, new C(w.from(r.create(a, null, s.marks)), 0, 0), 1, !0)
          ),
          c === !0 && sp(t, s, l, i),
          !1
        );
      }
    });
  }
  function sp(t, e, n, r) {
    e.forEach((o, i) => {
      if (o.isText) {
        let s,
          l = /\r?\n|\r/g;
        for (; (s = l.exec(o.text)); ) {
          let a = t.mapping.slice(r).map(n + 1 + i + s.index);
          t.replaceWith(a, a + 1, e.type.schema.linebreakReplacement.create());
        }
      }
    });
  }
  function lp(t, e, n, r) {
    e.forEach((o, i) => {
      if (o.type == o.type.schema.linebreakReplacement) {
        let s = t.mapping.slice(r).map(n + 1 + i);
        t.replaceWith(
          s,
          s + 1,
          e.type.schema.text(`
`)
        );
      }
    });
  }
  function ck(t, e, n) {
    let r = t.resolve(e),
      o = r.index();
    return r.parent.canReplaceWith(o, o + 1, n);
  }
  function dk(t, e, n, r, o) {
    let i = t.doc.nodeAt(e);
    if (!i) throw new RangeError('No node at given position');
    n || (n = i.type);
    let s = n.create(r, null, o || i.marks);
    if (i.isLeaf) return t.replaceWith(e, e + i.nodeSize, s);
    if (!n.validContent(i.content)) throw new RangeError('Invalid content for node type ' + n.name);
    t.step(new ae(e, e + i.nodeSize, e + 1, e + i.nodeSize - 1, new C(w.from(s), 0, 0), 1, !0));
  }
  function et(t, e, n = 1, r) {
    let o = t.resolve(e),
      i = o.depth - n,
      s = (r && r[r.length - 1]) || o.parent;
    if (
      i < 0 ||
      o.parent.type.spec.isolating ||
      !o.parent.canReplace(o.index(), o.parent.childCount) ||
      !s.type.validContent(o.parent.content.cutByIndex(o.index(), o.parent.childCount))
    )
      return !1;
    for (let c = o.depth - 1, d = n - 2; c > i; c--, d--) {
      let u = o.node(c),
        f = o.index(c);
      if (u.type.spec.isolating) return !1;
      let h = u.content.cutByIndex(f, u.childCount),
        p = r && r[d + 1];
      p && (h = h.replaceChild(0, p.type.create(p.attrs)));
      let m = (r && r[d]) || u;
      if (!u.canReplace(f + 1, u.childCount) || !m.type.validContent(h)) return !1;
    }
    let l = o.indexAfter(i),
      a = r && r[0];
    return o.node(i).canReplaceWith(l, l, a ? a.type : o.node(i + 1).type);
  }
  function uk(t, e, n = 1, r) {
    let o = t.doc.resolve(e),
      i = w.empty,
      s = w.empty;
    for (let l = o.depth, a = o.depth - n, c = n - 1; l > a; l--, c--) {
      i = w.from(o.node(l).copy(i));
      let d = r && r[c];
      s = w.from(d ? d.type.create(d.attrs, s) : o.node(l).copy(s));
    }
    t.step(new Ie(e, e, new C(i.append(s), n, n), !0));
  }
  function ot(t, e) {
    let n = t.resolve(e),
      r = n.index();
    return ap(n.nodeBefore, n.nodeAfter) && n.parent.canReplace(r, r + 1);
  }
  function fk(t, e) {
    e.content.size || t.type.compatibleContent(e.type);
    let n = t.contentMatchAt(t.childCount),
      { linebreakReplacement: r } = t.type.schema;
    for (let o = 0; o < e.childCount; o++) {
      let i = e.child(o),
        s = i.type == r ? t.type.schema.nodes.text : i.type;
      if (((n = n.matchType(s)), !n || !t.type.allowsMarks(i.marks))) return !1;
    }
    return n.validEnd;
  }
  function ap(t, e) {
    return !!(t && e && !t.isLeaf && fk(t, e));
  }
  function jn(t, e, n = -1) {
    let r = t.resolve(e);
    for (let o = r.depth; ; o--) {
      let i,
        s,
        l = r.index(o);
      if (
        (o == r.depth
          ? ((i = r.nodeBefore), (s = r.nodeAfter))
          : n > 0
            ? ((i = r.node(o + 1)), l++, (s = r.node(o).maybeChild(l)))
            : ((i = r.node(o).maybeChild(l - 1)), (s = r.node(o + 1))),
        i && !i.isTextblock && ap(i, s) && r.node(o).canReplace(l, l + 1))
      )
        return e;
      if (o == 0) break;
      e = n < 0 ? r.before(o) : r.after(o);
    }
  }
  function hk(t, e, n) {
    let r = null,
      { linebreakReplacement: o } = t.doc.type.schema,
      i = t.doc.resolve(e - n),
      s = i.node().type;
    if (o && s.inlineContent) {
      let d = s.whitespace == 'pre',
        u = !!s.contentMatch.matchType(o);
      d && !u ? (r = !1) : !d && u && (r = !0);
    }
    let l = t.steps.length;
    if (r === !1) {
      let d = t.doc.resolve(e + n);
      lp(t, d.node(), d.before(), l);
    }
    s.inlineContent && Ic(t, e + n - 1, s, i.node().contentMatchAt(i.index()), r == null);
    let a = t.mapping.slice(l),
      c = a.map(e - n);
    if ((t.step(new Ie(c, a.map(e + n, -1), C.empty, !0)), r === !0)) {
      let d = t.doc.resolve(c);
      sp(t, d.node(), d.before(), t.steps.length);
    }
    return t;
  }
  function pk(t, e, n) {
    let r = t.resolve(e);
    if (r.parent.canReplaceWith(r.index(), r.index(), n)) return e;
    if (r.parentOffset == 0)
      for (let o = r.depth - 1; o >= 0; o--) {
        let i = r.index(o);
        if (r.node(o).canReplaceWith(i, i, n)) return r.before(o + 1);
        if (i > 0) return null;
      }
    if (r.parentOffset == r.parent.content.size)
      for (let o = r.depth - 1; o >= 0; o--) {
        let i = r.indexAfter(o);
        if (r.node(o).canReplaceWith(i, i, n)) return r.after(o + 1);
        if (i < r.node(o).childCount) return null;
      }
    return null;
  }
  function ms(t, e, n) {
    let r = t.resolve(e);
    if (!n.content.size) return e;
    let o = n.content;
    for (let i = 0; i < n.openStart; i++) o = o.firstChild.content;
    for (let i = 1; i <= (n.openStart == 0 && n.size ? 2 : 1); i++)
      for (let s = r.depth; s >= 0; s--) {
        let l = s == r.depth ? 0 : r.pos <= (r.start(s + 1) + r.end(s + 1)) / 2 ? -1 : 1,
          a = r.index(s) + (l > 0 ? 1 : 0),
          c = r.node(s),
          d = !1;
        if (i == 1) d = c.canReplace(a, a, o);
        else {
          let u = c.contentMatchAt(a).findWrapping(o.firstChild.type);
          d = u && c.canReplaceWith(a, a, u[0]);
        }
        if (d) return l == 0 ? r.pos : l < 0 ? r.before(s + 1) : r.after(s + 1);
      }
    return null;
  }
  function Bo(t, e, n = e, r = C.empty) {
    if (e == n && !r.size) return null;
    let o = t.resolve(e),
      i = t.resolve(n);
    return cp(o, i, r) ? new Ie(e, n, r) : new Ac(o, i, r).fit();
  }
  function cp(t, e, n) {
    return (
      !n.openStart &&
      !n.openEnd &&
      t.start() == e.start() &&
      t.parent.canReplace(t.index(), e.index(), n.content)
    );
  }
  var Ac = class {
    constructor(e, n, r) {
      ((this.$from = e),
        (this.$to = n),
        (this.unplaced = r),
        (this.frontier = []),
        (this.placed = w.empty));
      for (let o = 0; o <= e.depth; o++) {
        let i = e.node(o);
        this.frontier.push({ type: i.type, match: i.contentMatchAt(e.indexAfter(o)) });
      }
      for (let o = e.depth; o > 0; o--) this.placed = w.from(e.node(o).copy(this.placed));
    }
    get depth() {
      return this.frontier.length - 1;
    }
    fit() {
      for (; this.unplaced.size; ) {
        let c = this.findFittable();
        c ? this.placeNodes(c) : this.openMore() || this.dropNode();
      }
      let e = this.mustMoveInline(),
        n = this.placed.size - this.depth - this.$from.depth,
        r = this.$from,
        o = this.close(e < 0 ? this.$to : r.doc.resolve(e));
      if (!o) return null;
      let i = this.placed,
        s = r.depth,
        l = o.depth;
      for (; s && l && i.childCount == 1; ) ((i = i.firstChild.content), s--, l--);
      let a = new C(i, s, l);
      return e > -1
        ? new ae(r.pos, e, this.$to.pos, this.$to.end(), a, n)
        : a.size || r.pos != this.$to.pos
          ? new Ie(r.pos, o.pos, a)
          : null;
    }
    findFittable() {
      let e = this.unplaced.openStart;
      for (let n = this.unplaced.content, r = 0, o = this.unplaced.openEnd; r < e; r++) {
        let i = n.firstChild;
        if ((n.childCount > 1 && (o = 0), i.type.spec.isolating && o <= r)) {
          e = r;
          break;
        }
        n = i.content;
      }
      for (let n = 1; n <= 2; n++)
        for (let r = n == 1 ? e : this.unplaced.openStart; r >= 0; r--) {
          let o,
            i = null;
          r
            ? ((i = Tc(this.unplaced.content, r - 1).firstChild), (o = i.content))
            : (o = this.unplaced.content);
          let s = o.firstChild;
          for (let l = this.depth; l >= 0; l--) {
            let { type: a, match: c } = this.frontier[l],
              d,
              u = null;
            if (
              n == 1 &&
              (s
                ? c.matchType(s.type) || (u = c.fillBefore(w.from(s), !1))
                : i && a.compatibleContent(i.type))
            )
              return { sliceDepth: r, frontierDepth: l, parent: i, inject: u };
            if (n == 2 && s && (d = c.findWrapping(s.type)))
              return { sliceDepth: r, frontierDepth: l, parent: i, wrap: d };
            if (i && c.matchType(i.type)) break;
          }
        }
    }
    openMore() {
      let { content: e, openStart: n, openEnd: r } = this.unplaced,
        o = Tc(e, n);
      return !o.childCount || o.firstChild.isLeaf
        ? !1
        : ((this.unplaced = new C(e, n + 1, Math.max(r, o.size + n >= e.size - r ? n + 1 : 0))),
          !0);
    }
    dropNode() {
      let { content: e, openStart: n, openEnd: r } = this.unplaced,
        o = Tc(e, n);
      if (o.childCount <= 1 && n > 0) {
        let i = e.size - n <= n + o.size;
        this.unplaced = new C(Oo(e, n - 1, 1), n - 1, i ? n - 1 : r);
      } else this.unplaced = new C(Oo(e, n, 1), n, r);
    }
    placeNodes({ sliceDepth: e, frontierDepth: n, parent: r, inject: o, wrap: i }) {
      for (; this.depth > n; ) this.closeFrontierNode();
      if (i) for (let m = 0; m < i.length; m++) this.openFrontierNode(i[m]);
      let s = this.unplaced,
        l = r ? r.content : s.content,
        a = s.openStart - e,
        c = 0,
        d = [],
        { match: u, type: f } = this.frontier[n];
      if (o) {
        for (let m = 0; m < o.childCount; m++) d.push(o.child(m));
        u = u.matchFragment(o);
      }
      let h = l.size + e - (s.content.size - s.openEnd);
      for (; c < l.childCount; ) {
        let m = l.child(c),
          g = u.matchType(m.type);
        if (!g) break;
        (c++,
          (c > 1 || a == 0 || m.content.size) &&
            ((u = g),
            d.push(
              dp(m.mark(f.allowedMarks(m.marks)), c == 1 ? a : 0, c == l.childCount ? h : -1)
            )));
      }
      let p = c == l.childCount;
      (p || (h = -1),
        (this.placed = Do(this.placed, n, w.from(d))),
        (this.frontier[n].match = u),
        p &&
          h < 0 &&
          r &&
          r.type == this.frontier[this.depth].type &&
          this.frontier.length > 1 &&
          this.closeFrontierNode());
      for (let m = 0, g = l; m < h; m++) {
        let y = g.lastChild;
        (this.frontier.push({ type: y.type, match: y.contentMatchAt(y.childCount) }),
          (g = y.content));
      }
      this.unplaced = p
        ? e == 0
          ? C.empty
          : new C(Oo(s.content, e - 1, 1), e - 1, h < 0 ? s.openEnd : e - 1)
        : new C(Oo(s.content, e, c), s.openStart, s.openEnd);
    }
    mustMoveInline() {
      if (!this.$to.parent.isTextblock) return -1;
      let e = this.frontier[this.depth],
        n;
      if (
        !e.type.isTextblock ||
        !vc(this.$to, this.$to.depth, e.type, e.match, !1) ||
        (this.$to.depth == this.depth &&
          (n = this.findCloseLevel(this.$to)) &&
          n.depth == this.depth)
      )
        return -1;
      let { depth: r } = this.$to,
        o = this.$to.after(r);
      for (; r > 1 && o == this.$to.end(--r); ) ++o;
      return o;
    }
    findCloseLevel(e) {
      e: for (let n = Math.min(this.depth, e.depth); n >= 0; n--) {
        let { match: r, type: o } = this.frontier[n],
          i = n < e.depth && e.end(n + 1) == e.pos + (e.depth - (n + 1)),
          s = vc(e, n, o, r, i);
        if (s) {
          for (let l = n - 1; l >= 0; l--) {
            let { match: a, type: c } = this.frontier[l],
              d = vc(e, l, c, a, !0);
            if (!d || d.childCount) continue e;
          }
          return { depth: n, fit: s, move: i ? e.doc.resolve(e.after(n + 1)) : e };
        }
      }
    }
    close(e) {
      let n = this.findCloseLevel(e);
      if (!n) return null;
      for (; this.depth > n.depth; ) this.closeFrontierNode();
      (n.fit.childCount && (this.placed = Do(this.placed, n.depth, n.fit)), (e = n.move));
      for (let r = n.depth + 1; r <= e.depth; r++) {
        let o = e.node(r),
          i = o.type.contentMatch.fillBefore(o.content, !0, e.index(r));
        this.openFrontierNode(o.type, o.attrs, i);
      }
      return e;
    }
    openFrontierNode(e, n = null, r) {
      let o = this.frontier[this.depth];
      ((o.match = o.match.matchType(e)),
        (this.placed = Do(this.placed, this.depth, w.from(e.create(n, r)))),
        this.frontier.push({ type: e, match: e.contentMatch }));
    }
    closeFrontierNode() {
      let n = this.frontier.pop().match.fillBefore(w.empty, !0);
      n.childCount && (this.placed = Do(this.placed, this.frontier.length, n));
    }
  };
  function Oo(t, e, n) {
    return e == 0
      ? t.cutByIndex(n, t.childCount)
      : t.replaceChild(0, t.firstChild.copy(Oo(t.firstChild.content, e - 1, n)));
  }
  function Do(t, e, n) {
    return e == 0
      ? t.append(n)
      : t.replaceChild(t.childCount - 1, t.lastChild.copy(Do(t.lastChild.content, e - 1, n)));
  }
  function Tc(t, e) {
    for (let n = 0; n < e; n++) t = t.firstChild.content;
    return t;
  }
  function dp(t, e, n) {
    if (e <= 0) return t;
    let r = t.content;
    return (
      e > 1 && (r = r.replaceChild(0, dp(r.firstChild, e - 1, r.childCount == 1 ? n - 1 : 0))),
      e > 0 &&
        ((r = t.type.contentMatch.fillBefore(r).append(r)),
        n <= 0 && (r = r.append(t.type.contentMatch.matchFragment(r).fillBefore(w.empty, !0)))),
      t.copy(r)
    );
  }
  function vc(t, e, n, r, o) {
    let i = t.node(e),
      s = o ? t.indexAfter(e) : t.index(e);
    if (s == i.childCount && !n.compatibleContent(i.type)) return null;
    let l = r.fillBefore(i.content, !0, s);
    return l && !mk(n, i.content, s) ? l : null;
  }
  function mk(t, e, n) {
    for (let r = n; r < e.childCount; r++) if (!t.allowsMarks(e.child(r).marks)) return !0;
    return !1;
  }
  function gk(t) {
    return t.spec.defining || t.spec.definingForContent;
  }
  function yk(t, e, n, r) {
    if (!r.size) return t.deleteRange(e, n);
    let o = t.doc.resolve(e),
      i = t.doc.resolve(n);
    if (cp(o, i, r)) return t.step(new Ie(e, n, r));
    let s = fp(o, i);
    s[s.length - 1] == 0 && s.pop();
    let l = -(o.depth + 1);
    s.unshift(l);
    for (let f = o.depth, h = o.pos - 1; f > 0; f--, h--) {
      let p = o.node(f).type.spec;
      if (p.defining || p.definingAsContext || p.isolating) break;
      s.indexOf(f) > -1 ? (l = f) : o.before(f) == h && s.splice(1, 0, -f);
    }
    let a = s.indexOf(l),
      c = [],
      d = r.openStart;
    for (let f = r.content, h = 0; ; h++) {
      let p = f.firstChild;
      if ((c.push(p), h == r.openStart)) break;
      f = p.content;
    }
    for (let f = d - 1; f >= 0; f--) {
      let h = c[f],
        p = gk(h.type);
      if (p && !h.sameMarkup(o.node(Math.abs(l) - 1))) d = f;
      else if (p || !h.type.isTextblock) break;
    }
    for (let f = r.openStart; f >= 0; f--) {
      let h = (f + d + 1) % (r.openStart + 1),
        p = c[h];
      if (p)
        for (let m = 0; m < s.length; m++) {
          let g = s[(m + a) % s.length],
            y = !0;
          g < 0 && ((y = !1), (g = -g));
          let b = o.node(g - 1),
            x = o.index(g - 1);
          if (b.canReplaceWith(x, x, p.type, p.marks))
            return t.replace(
              o.before(g),
              y ? i.after(g) : n,
              new C(up(r.content, 0, r.openStart, h), h, r.openEnd)
            );
        }
    }
    let u = t.steps.length;
    for (let f = s.length - 1; f >= 0 && (t.replace(e, n, r), !(t.steps.length > u)); f--) {
      let h = s[f];
      h < 0 || ((e = o.before(h)), (n = i.after(h)));
    }
  }
  function up(t, e, n, r, o) {
    if (e < n) {
      let i = t.firstChild;
      t = t.replaceChild(0, i.copy(up(i.content, e + 1, n, r, i)));
    }
    if (e > r) {
      let i = o.contentMatchAt(0),
        s = i.fillBefore(t).append(t);
      t = s.append(i.matchFragment(s).fillBefore(w.empty, !0));
    }
    return t;
  }
  function bk(t, e, n, r) {
    if (!r.isInline && e == n && t.doc.resolve(e).parent.content.size) {
      let o = pk(t.doc, e, r.type);
      o != null && (e = n = o);
    }
    t.replaceRange(e, n, new C(w.from(r), 0, 0));
  }
  function wk(t, e, n) {
    let r = t.doc.resolve(e),
      o = t.doc.resolve(n),
      i = fp(r, o);
    for (let s = 0; s < i.length; s++) {
      let l = i[s],
        a = s == i.length - 1;
      if ((a && l == 0) || r.node(l).type.contentMatch.validEnd)
        return t.delete(r.start(l), o.end(l));
      if (l > 0 && (a || r.node(l - 1).canReplace(r.index(l - 1), o.indexAfter(l - 1))))
        return t.delete(r.before(l), o.after(l));
    }
    for (let s = 1; s <= r.depth && s <= o.depth; s++)
      if (
        e - r.start(s) == r.depth - s &&
        n > r.end(s) &&
        o.end(s) - n != o.depth - s &&
        r.start(s - 1) == o.start(s - 1) &&
        r.node(s - 1).canReplace(r.index(s - 1), o.index(s - 1))
      )
        return t.delete(r.before(s), n);
    t.delete(e, n);
  }
  function fp(t, e) {
    let n = [],
      r = Math.min(t.depth, e.depth);
    for (let o = r; o >= 0; o--) {
      let i = t.start(o);
      if (
        i < t.pos - (t.depth - o) ||
        e.end(o) > e.pos + (e.depth - o) ||
        t.node(o).type.spec.isolating ||
        e.node(o).type.spec.isolating
      )
        break;
      (i == e.start(o) ||
        (o == t.depth &&
          o == e.depth &&
          t.parent.inlineContent &&
          e.parent.inlineContent &&
          o &&
          e.start(o - 1) == i - 1)) &&
        n.push(o);
    }
    return n;
  }
  var hs = class t extends be {
    constructor(e, n, r) {
      (super(), (this.pos = e), (this.attr = n), (this.value = r));
    }
    apply(e) {
      let n = e.nodeAt(this.pos);
      if (!n) return ke.fail("No node at attribute step's position");
      let r = Object.create(null);
      for (let i in n.attrs) r[i] = n.attrs[i];
      r[this.attr] = this.value;
      let o = n.type.create(r, null, n.marks);
      return ke.fromReplace(e, this.pos, this.pos + 1, new C(w.from(o), 0, n.isLeaf ? 0 : 1));
    }
    getMap() {
      return Wt.empty;
    }
    invert(e) {
      return new t(this.pos, this.attr, e.nodeAt(this.pos).attrs[this.attr]);
    }
    map(e) {
      let n = e.mapResult(this.pos, 1);
      return n.deletedAfter ? null : new t(n.pos, this.attr, this.value);
    }
    toJSON() {
      return { stepType: 'attr', pos: this.pos, attr: this.attr, value: this.value };
    }
    static fromJSON(e, n) {
      if (typeof n.pos != 'number' || typeof n.attr != 'string')
        throw new RangeError('Invalid input for AttrStep.fromJSON');
      return new t(n.pos, n.attr, n.value);
    }
  };
  be.jsonID('attr', hs);
  var ps = class t extends be {
    constructor(e, n) {
      (super(), (this.attr = e), (this.value = n));
    }
    apply(e) {
      let n = Object.create(null);
      for (let o in e.attrs) n[o] = e.attrs[o];
      n[this.attr] = this.value;
      let r = e.type.create(n, e.content, e.marks);
      return ke.ok(r);
    }
    getMap() {
      return Wt.empty;
    }
    invert(e) {
      return new t(this.attr, e.attrs[this.attr]);
    }
    map(e) {
      return this;
    }
    toJSON() {
      return { stepType: 'docAttr', attr: this.attr, value: this.value };
    }
    static fromJSON(e, n) {
      if (typeof n.attr != 'string') throw new RangeError('Invalid input for DocAttrStep.fromJSON');
      return new t(n.attr, n.value);
    }
  };
  be.jsonID('docAttr', ps);
  var Nr = class extends Error {};
  Nr = function t(e) {
    let n = Error.call(this, e);
    return ((n.__proto__ = t.prototype), n);
  };
  Nr.prototype = Object.create(Error.prototype);
  Nr.prototype.constructor = Nr;
  Nr.prototype.name = 'TransformError';
  var mn = class {
    constructor(e) {
      ((this.doc = e), (this.steps = []), (this.docs = []), (this.mapping = new Lo()));
    }
    get before() {
      return this.docs.length ? this.docs[0] : this.doc;
    }
    step(e) {
      let n = this.maybeStep(e);
      if (n.failed) throw new Nr(n.failed);
      return this;
    }
    maybeStep(e) {
      let n = e.apply(this.doc);
      return (n.failed || this.addStep(e, n.doc), n);
    }
    get docChanged() {
      return this.steps.length > 0;
    }
    addStep(e, n) {
      (this.docs.push(this.doc),
        this.steps.push(e),
        this.mapping.appendMap(e.getMap()),
        (this.doc = n));
    }
    replace(e, n = e, r = C.empty) {
      let o = Bo(this.doc, e, n, r);
      return (o && this.step(o), this);
    }
    replaceWith(e, n, r) {
      return this.replace(e, n, new C(w.from(r), 0, 0));
    }
    delete(e, n) {
      return this.replace(e, n, C.empty);
    }
    insert(e, n) {
      return this.replaceWith(e, e, n);
    }
    replaceRange(e, n, r) {
      return (yk(this, e, n, r), this);
    }
    replaceRangeWith(e, n, r) {
      return (bk(this, e, n, r), this);
    }
    deleteRange(e, n) {
      return (wk(this, e, n), this);
    }
    lift(e, n) {
      return (ok(this, e, n), this);
    }
    join(e, n = 1) {
      return (hk(this, e, n), this);
    }
    wrap(e, n) {
      return (lk(this, e, n), this);
    }
    setBlockType(e, n = e, r, o = null) {
      return (ak(this, e, n, r, o), this);
    }
    setNodeMarkup(e, n, r = null, o) {
      return (dk(this, e, n, r, o), this);
    }
    setNodeAttribute(e, n, r) {
      return (this.step(new hs(e, n, r)), this);
    }
    setDocAttribute(e, n) {
      return (this.step(new ps(e, n)), this);
    }
    addNodeMark(e, n) {
      return (this.step(new _o(e, n)), this);
    }
    removeNodeMark(e, n) {
      let r = this.doc.nodeAt(e);
      if (!r) throw new RangeError('No node at position ' + e);
      if (n instanceof j) n.isInSet(r.marks) && this.step(new Ar(e, n));
      else {
        let o = r.marks,
          i,
          s = [];
        for (; (i = n.isInSet(o)); ) (s.push(new Ar(e, i)), (o = i.removeFromSet(o)));
        for (let l = s.length - 1; l >= 0; l--) this.step(s[l]);
      }
      return this;
    }
    split(e, n = 1, r) {
      return (uk(this, e, n, r), this);
    }
    addMark(e, n, r) {
      return (tk(this, e, n, r), this);
    }
    removeMark(e, n, r) {
      return (nk(this, e, n, r), this);
    }
    clearIncompatible(e, n, r) {
      return (Ic(this, e, n, r), this);
    }
  };
  var Oc = Object.create(null),
    D = class {
      constructor(e, n, r) {
        ((this.$anchor = e), (this.$head = n), (this.ranges = r || [new Dr(e.min(n), e.max(n))]));
      }
      get anchor() {
        return this.$anchor.pos;
      }
      get head() {
        return this.$head.pos;
      }
      get from() {
        return this.$from.pos;
      }
      get to() {
        return this.$to.pos;
      }
      get $from() {
        return this.ranges[0].$from;
      }
      get $to() {
        return this.ranges[0].$to;
      }
      get empty() {
        let e = this.ranges;
        for (let n = 0; n < e.length; n++) if (e[n].$from.pos != e[n].$to.pos) return !1;
        return !0;
      }
      content() {
        return this.$from.doc.slice(this.from, this.to, !0);
      }
      replace(e, n = C.empty) {
        let r = n.content.lastChild,
          o = null;
        for (let l = 0; l < n.openEnd; l++) ((o = r), (r = r.lastChild));
        let i = e.steps.length,
          s = this.ranges;
        for (let l = 0; l < s.length; l++) {
          let { $from: a, $to: c } = s[l],
            d = e.mapping.slice(i);
          (e.replaceRange(d.map(a.pos), d.map(c.pos), l ? C.empty : n),
            l == 0 && mp(e, i, (r ? r.isInline : o && o.isTextblock) ? -1 : 1));
        }
      }
      replaceWith(e, n) {
        let r = e.steps.length,
          o = this.ranges;
        for (let i = 0; i < o.length; i++) {
          let { $from: s, $to: l } = o[i],
            a = e.mapping.slice(r),
            c = a.map(s.pos),
            d = a.map(l.pos);
          i ? e.deleteRange(c, d) : (e.replaceRangeWith(c, d, n), mp(e, r, n.isInline ? -1 : 1));
        }
      }
      static findFrom(e, n, r = !1) {
        let o = e.parent.inlineContent ? new T(e) : Or(e.node(0), e.parent, e.pos, e.index(), n, r);
        if (o) return o;
        for (let i = e.depth - 1; i >= 0; i--) {
          let s =
            n < 0
              ? Or(e.node(0), e.node(i), e.before(i + 1), e.index(i), n, r)
              : Or(e.node(0), e.node(i), e.after(i + 1), e.index(i) + 1, n, r);
          if (s) return s;
        }
        return null;
      }
      static near(e, n = 1) {
        return this.findFrom(e, n) || this.findFrom(e, -n) || new Se(e.node(0));
      }
      static atStart(e) {
        return Or(e, e, 0, 0, 1) || new Se(e);
      }
      static atEnd(e) {
        return Or(e, e, e.content.size, e.childCount, -1) || new Se(e);
      }
      static fromJSON(e, n) {
        if (!n || !n.type) throw new RangeError('Invalid input for Selection.fromJSON');
        let r = Oc[n.type];
        if (!r) throw new RangeError(`No selection type ${n.type} defined`);
        return r.fromJSON(e, n);
      }
      static jsonID(e, n) {
        if (e in Oc) throw new RangeError('Duplicate use of selection JSON ID ' + e);
        return ((Oc[e] = n), (n.prototype.jsonID = e), n);
      }
      getBookmark() {
        return T.between(this.$anchor, this.$head).getBookmark();
      }
    };
  D.prototype.visible = !0;
  var Dr = class {
      constructor(e, n) {
        ((this.$from = e), (this.$to = n));
      }
    },
    hp = !1;
  function pp(t) {
    !hp &&
      !t.parent.inlineContent &&
      ((hp = !0),
      console.warn(
        'TextSelection endpoint not pointing into a node with inline content (' +
          t.parent.type.name +
          ')'
      ));
  }
  var T = class t extends D {
    constructor(e, n = e) {
      (pp(e), pp(n), super(e, n));
    }
    get $cursor() {
      return this.$anchor.pos == this.$head.pos ? this.$head : null;
    }
    map(e, n) {
      let r = e.resolve(n.map(this.head));
      if (!r.parent.inlineContent) return D.near(r);
      let o = e.resolve(n.map(this.anchor));
      return new t(o.parent.inlineContent ? o : r, r);
    }
    replace(e, n = C.empty) {
      if ((super.replace(e, n), n == C.empty)) {
        let r = this.$from.marksAcross(this.$to);
        r && e.ensureMarks(r);
      }
    }
    eq(e) {
      return e instanceof t && e.anchor == this.anchor && e.head == this.head;
    }
    getBookmark() {
      return new ys(this.anchor, this.head);
    }
    toJSON() {
      return { type: 'text', anchor: this.anchor, head: this.head };
    }
    static fromJSON(e, n) {
      if (typeof n.anchor != 'number' || typeof n.head != 'number')
        throw new RangeError('Invalid input for TextSelection.fromJSON');
      return new t(e.resolve(n.anchor), e.resolve(n.head));
    }
    static create(e, n, r = n) {
      let o = e.resolve(n);
      return new this(o, r == n ? o : e.resolve(r));
    }
    static between(e, n, r) {
      let o = e.pos - n.pos;
      if (((!r || o) && (r = o >= 0 ? 1 : -1), !n.parent.inlineContent)) {
        let i = D.findFrom(n, r, !0) || D.findFrom(n, -r, !0);
        if (i) n = i.$head;
        else return D.near(n, r);
      }
      return (
        e.parent.inlineContent ||
          (o == 0
            ? (e = n)
            : ((e = (D.findFrom(e, -r, !0) || D.findFrom(e, r, !0)).$anchor),
              e.pos < n.pos != o < 0 && (e = n))),
        new t(e, n)
      );
    }
  };
  D.jsonID('text', T);
  var ys = class t {
      constructor(e, n) {
        ((this.anchor = e), (this.head = n));
      }
      map(e) {
        return new t(e.map(this.anchor), e.map(this.head));
      }
      resolve(e) {
        return T.between(e.resolve(this.anchor), e.resolve(this.head));
      }
    },
    N = class t extends D {
      constructor(e) {
        let n = e.nodeAfter,
          r = e.node(0).resolve(e.pos + n.nodeSize);
        (super(e, r), (this.node = n));
      }
      map(e, n) {
        let { deleted: r, pos: o } = n.mapResult(this.anchor),
          i = e.resolve(o);
        return r ? D.near(i) : new t(i);
      }
      content() {
        return new C(w.from(this.node), 0, 0);
      }
      eq(e) {
        return e instanceof t && e.anchor == this.anchor;
      }
      toJSON() {
        return { type: 'node', anchor: this.anchor };
      }
      getBookmark() {
        return new Rc(this.anchor);
      }
      static fromJSON(e, n) {
        if (typeof n.anchor != 'number')
          throw new RangeError('Invalid input for NodeSelection.fromJSON');
        return new t(e.resolve(n.anchor));
      }
      static create(e, n) {
        return new t(e.resolve(n));
      }
      static isSelectable(e) {
        return !e.isText && e.type.spec.selectable !== !1;
      }
    };
  N.prototype.visible = !1;
  D.jsonID('node', N);
  var Rc = class t {
      constructor(e) {
        this.anchor = e;
      }
      map(e) {
        let { deleted: n, pos: r } = e.mapResult(this.anchor);
        return n ? new ys(r, r) : new t(r);
      }
      resolve(e) {
        let n = e.resolve(this.anchor),
          r = n.nodeAfter;
        return r && N.isSelectable(r) ? new N(n) : D.near(n);
      }
    },
    Se = class t extends D {
      constructor(e) {
        super(e.resolve(0), e.resolve(e.content.size));
      }
      replace(e, n = C.empty) {
        if (n == C.empty) {
          e.delete(0, e.doc.content.size);
          let r = D.atStart(e.doc);
          r.eq(e.selection) || e.setSelection(r);
        } else super.replace(e, n);
      }
      toJSON() {
        return { type: 'all' };
      }
      static fromJSON(e) {
        return new t(e);
      }
      map(e) {
        return new t(e);
      }
      eq(e) {
        return e instanceof t;
      }
      getBookmark() {
        return xk;
      }
    };
  D.jsonID('all', Se);
  var xk = {
    map() {
      return this;
    },
    resolve(t) {
      return new Se(t);
    },
  };
  function Or(t, e, n, r, o, i = !1) {
    if (e.inlineContent) return T.create(t, n);
    for (let s = r - (o > 0 ? 0 : 1); o > 0 ? s < e.childCount : s >= 0; s += o) {
      let l = e.child(s);
      if (l.isAtom) {
        if (!i && N.isSelectable(l)) return N.create(t, n - (o < 0 ? l.nodeSize : 0));
      } else {
        let a = Or(t, l, n + o, o < 0 ? l.childCount : 0, o, i);
        if (a) return a;
      }
      n += l.nodeSize * o;
    }
    return null;
  }
  function mp(t, e, n) {
    let r = t.steps.length - 1;
    if (r < e) return;
    let o = t.steps[r];
    if (!(o instanceof Ie || o instanceof ae)) return;
    let i = t.mapping.maps[r],
      s;
    (i.forEach((l, a, c, d) => {
      s == null && (s = d);
    }),
      t.setSelection(D.near(t.doc.resolve(s), n)));
  }
  var gp = 1,
    gs = 2,
    yp = 4,
    Lc = class extends mn {
      constructor(e) {
        (super(e.doc),
          (this.curSelectionFor = 0),
          (this.updated = 0),
          (this.meta = Object.create(null)),
          (this.time = Date.now()),
          (this.curSelection = e.selection),
          (this.storedMarks = e.storedMarks));
      }
      get selection() {
        return (
          this.curSelectionFor < this.steps.length &&
            ((this.curSelection = this.curSelection.map(
              this.doc,
              this.mapping.slice(this.curSelectionFor)
            )),
            (this.curSelectionFor = this.steps.length)),
          this.curSelection
        );
      }
      setSelection(e) {
        if (e.$from.doc != this.doc)
          throw new RangeError(
            'Selection passed to setSelection must point at the current document'
          );
        return (
          (this.curSelection = e),
          (this.curSelectionFor = this.steps.length),
          (this.updated = (this.updated | gp) & ~gs),
          (this.storedMarks = null),
          this
        );
      }
      get selectionSet() {
        return (this.updated & gp) > 0;
      }
      setStoredMarks(e) {
        return ((this.storedMarks = e), (this.updated |= gs), this);
      }
      ensureMarks(e) {
        return (
          j.sameSet(this.storedMarks || this.selection.$from.marks(), e) || this.setStoredMarks(e),
          this
        );
      }
      addStoredMark(e) {
        return this.ensureMarks(e.addToSet(this.storedMarks || this.selection.$head.marks()));
      }
      removeStoredMark(e) {
        return this.ensureMarks(e.removeFromSet(this.storedMarks || this.selection.$head.marks()));
      }
      get storedMarksSet() {
        return (this.updated & gs) > 0;
      }
      addStep(e, n) {
        (super.addStep(e, n), (this.updated = this.updated & ~gs), (this.storedMarks = null));
      }
      setTime(e) {
        return ((this.time = e), this);
      }
      replaceSelection(e) {
        return (this.selection.replace(this, e), this);
      }
      replaceSelectionWith(e, n = !0) {
        let r = this.selection;
        return (
          n &&
            (e = e.mark(
              this.storedMarks || (r.empty ? r.$from.marks() : r.$from.marksAcross(r.$to) || j.none)
            )),
          r.replaceWith(this, e),
          this
        );
      }
      deleteSelection() {
        return (this.selection.replace(this), this);
      }
      insertText(e, n, r) {
        let o = this.doc.type.schema;
        if (n == null) return e ? this.replaceSelectionWith(o.text(e), !0) : this.deleteSelection();
        {
          if ((r == null && (r = n), !e)) return this.deleteRange(n, r);
          let i = this.storedMarks;
          if (!i) {
            let s = this.doc.resolve(n);
            i = r == n ? s.marks() : s.marksAcross(this.doc.resolve(r));
          }
          return (
            this.replaceRangeWith(n, r, o.text(e, i)),
            !this.selection.empty &&
              this.selection.to == n + e.length &&
              this.setSelection(D.near(this.selection.$to)),
            this
          );
        }
      }
      setMeta(e, n) {
        return ((this.meta[typeof e == 'string' ? e : e.key] = n), this);
      }
      getMeta(e) {
        return this.meta[typeof e == 'string' ? e : e.key];
      }
      get isGeneric() {
        for (let e in this.meta) return !1;
        return !0;
      }
      scrollIntoView() {
        return ((this.updated |= yp), this);
      }
      get scrolledIntoView() {
        return (this.updated & yp) > 0;
      }
    };
  function bp(t, e) {
    return !e || !t ? t : t.bind(e);
  }
  var Kn = class {
      constructor(e, n, r) {
        ((this.name = e), (this.init = bp(n.init, r)), (this.apply = bp(n.apply, r)));
      }
    },
    kk = [
      new Kn('doc', {
        init(t) {
          return t.doc || t.schema.topNodeType.createAndFill();
        },
        apply(t) {
          return t.doc;
        },
      }),
      new Kn('selection', {
        init(t, e) {
          return t.selection || D.atStart(e.doc);
        },
        apply(t) {
          return t.selection;
        },
      }),
      new Kn('storedMarks', {
        init(t) {
          return t.storedMarks || null;
        },
        apply(t, e, n, r) {
          return r.selection.$cursor ? t.storedMarks : null;
        },
      }),
      new Kn('scrollToSelection', {
        init() {
          return 0;
        },
        apply(t, e) {
          return t.scrolledIntoView ? e + 1 : e;
        },
      }),
    ],
    $o = class {
      constructor(e, n) {
        ((this.schema = e),
          (this.plugins = []),
          (this.pluginsByKey = Object.create(null)),
          (this.fields = kk.slice()),
          n &&
            n.forEach((r) => {
              if (this.pluginsByKey[r.key])
                throw new RangeError(
                  'Adding different instances of a keyed plugin (' + r.key + ')'
                );
              (this.plugins.push(r),
                (this.pluginsByKey[r.key] = r),
                r.spec.state && this.fields.push(new Kn(r.key, r.spec.state, r)));
            }));
      }
    },
    bs = class t {
      constructor(e) {
        this.config = e;
      }
      get schema() {
        return this.config.schema;
      }
      get plugins() {
        return this.config.plugins;
      }
      apply(e) {
        return this.applyTransaction(e).state;
      }
      filterTransaction(e, n = -1) {
        for (let r = 0; r < this.config.plugins.length; r++)
          if (r != n) {
            let o = this.config.plugins[r];
            if (o.spec.filterTransaction && !o.spec.filterTransaction.call(o, e, this)) return !1;
          }
        return !0;
      }
      applyTransaction(e) {
        if (!this.filterTransaction(e)) return { state: this, transactions: [] };
        let n = [e],
          r = this.applyInner(e),
          o = null;
        for (;;) {
          let i = !1;
          for (let s = 0; s < this.config.plugins.length; s++) {
            let l = this.config.plugins[s];
            if (l.spec.appendTransaction) {
              let a = o ? o[s].n : 0,
                c = o ? o[s].state : this,
                d = a < n.length && l.spec.appendTransaction.call(l, a ? n.slice(a) : n, c, r);
              if (d && r.filterTransaction(d, s)) {
                if ((d.setMeta('appendedTransaction', e), !o)) {
                  o = [];
                  for (let u = 0; u < this.config.plugins.length; u++)
                    o.push(u < s ? { state: r, n: n.length } : { state: this, n: 0 });
                }
                (n.push(d), (r = r.applyInner(d)), (i = !0));
              }
              o && (o[s] = { state: r, n: n.length });
            }
          }
          if (!i) return { state: r, transactions: n };
        }
      }
      applyInner(e) {
        if (!e.before.eq(this.doc)) throw new RangeError('Applying a mismatched transaction');
        let n = new t(this.config),
          r = this.config.fields;
        for (let o = 0; o < r.length; o++) {
          let i = r[o];
          n[i.name] = i.apply(e, this[i.name], this, n);
        }
        return n;
      }
      get tr() {
        return new Lc(this);
      }
      static create(e) {
        let n = new $o(e.doc ? e.doc.type.schema : e.schema, e.plugins),
          r = new t(n);
        for (let o = 0; o < n.fields.length; o++) r[n.fields[o].name] = n.fields[o].init(e, r);
        return r;
      }
      reconfigure(e) {
        let n = new $o(this.schema, e.plugins),
          r = n.fields,
          o = new t(n);
        for (let i = 0; i < r.length; i++) {
          let s = r[i].name;
          o[s] = this.hasOwnProperty(s) ? this[s] : r[i].init(e, o);
        }
        return o;
      }
      toJSON(e) {
        let n = { doc: this.doc.toJSON(), selection: this.selection.toJSON() };
        if (
          (this.storedMarks && (n.storedMarks = this.storedMarks.map((r) => r.toJSON())),
          e && typeof e == 'object')
        )
          for (let r in e) {
            if (r == 'doc' || r == 'selection')
              throw new RangeError('The JSON fields `doc` and `selection` are reserved');
            let o = e[r],
              i = o.spec.state;
            i && i.toJSON && (n[r] = i.toJSON.call(o, this[o.key]));
          }
        return n;
      }
      static fromJSON(e, n, r) {
        if (!n) throw new RangeError('Invalid input for EditorState.fromJSON');
        if (!e.schema) throw new RangeError("Required config field 'schema' missing");
        let o = new $o(e.schema, e.plugins),
          i = new t(o);
        return (
          o.fields.forEach((s) => {
            if (s.name == 'doc') i.doc = je.fromJSON(e.schema, n.doc);
            else if (s.name == 'selection') i.selection = D.fromJSON(i.doc, n.selection);
            else if (s.name == 'storedMarks')
              n.storedMarks && (i.storedMarks = n.storedMarks.map(e.schema.markFromJSON));
            else {
              if (r)
                for (let l in r) {
                  let a = r[l],
                    c = a.spec.state;
                  if (
                    a.key == s.name &&
                    c &&
                    c.fromJSON &&
                    Object.prototype.hasOwnProperty.call(n, l)
                  ) {
                    i[s.name] = c.fromJSON.call(a, e, n[l], i);
                    return;
                  }
                }
              i[s.name] = s.init(e, i);
            }
          }),
          i
        );
      }
    };
  function wp(t, e, n) {
    for (let r in t) {
      let o = t[r];
      (o instanceof Function ? (o = o.bind(e)) : r == 'handleDOMEvents' && (o = wp(o, e, {})),
        (n[r] = o));
    }
    return n;
  }
  var E = class {
      constructor(e) {
        ((this.spec = e),
          (this.props = {}),
          e.props && wp(e.props, this, this.props),
          (this.key = e.key ? e.key.key : xp('plugin')));
      }
      getState(e) {
        return e[this.key];
      }
    },
    Dc = Object.create(null);
  function xp(t) {
    return t in Dc ? t + '$' + ++Dc[t] : ((Dc[t] = 0), t + '$');
  }
  var I = class {
    constructor(e = 'key') {
      this.key = xp(e);
    }
    get(e) {
      return e.config.pluginsByKey[this.key];
    }
    getState(e) {
      return e[this.key];
    }
  };
  var ws = (t, e) =>
    t.selection.empty ? !1 : (e && e(t.tr.deleteSelection().scrollIntoView()), !0);
  function Sp(t, e) {
    let { $cursor: n } = t.selection;
    return !n || (e ? !e.endOfTextblock('backward', t) : n.parentOffset > 0) ? null : n;
  }
  var _c = (t, e, n) => {
      let r = Sp(t, n);
      if (!r) return !1;
      let o = $c(r);
      if (!o) {
        let s = r.blockRange(),
          l = s && Kt(s);
        return l == null ? !1 : (e && e(t.tr.lift(s, l).scrollIntoView()), !0);
      }
      let i = o.nodeBefore;
      if (Op(t, o, e, -1)) return !0;
      if (r.parent.content.size == 0 && (Rr(i, 'end') || N.isSelectable(i)))
        for (let s = r.depth; ; s--) {
          let l = Bo(t.doc, r.before(s), r.after(s), C.empty);
          if (l && l.slice.size < l.to - l.from) {
            if (e) {
              let a = t.tr.step(l);
              (a.setSelection(
                Rr(i, 'end')
                  ? D.findFrom(a.doc.resolve(a.mapping.map(o.pos, -1)), -1)
                  : N.create(a.doc, o.pos - i.nodeSize)
              ),
                e(a.scrollIntoView()));
            }
            return !0;
          }
          if (s == 1 || r.node(s - 1).childCount > 1) break;
        }
      return i.isAtom && o.depth == r.depth - 1
        ? (e && e(t.tr.delete(o.pos - i.nodeSize, o.pos).scrollIntoView()), !0)
        : !1;
    },
    Cp = (t, e, n) => {
      let r = Sp(t, n);
      if (!r) return !1;
      let o = $c(r);
      return o ? Tp(t, o, e) : !1;
    },
    Mp = (t, e, n) => {
      let r = vp(t, n);
      if (!r) return !1;
      let o = Hc(r);
      return o ? Tp(t, o, e) : !1;
    };
  function Tp(t, e, n) {
    let r = e.nodeBefore,
      o = r,
      i = e.pos - 1;
    for (; !o.isTextblock; i--) {
      if (o.type.spec.isolating) return !1;
      let d = o.lastChild;
      if (!d) return !1;
      o = d;
    }
    let s = e.nodeAfter,
      l = s,
      a = e.pos + 1;
    for (; !l.isTextblock; a++) {
      if (l.type.spec.isolating) return !1;
      let d = l.firstChild;
      if (!d) return !1;
      l = d;
    }
    let c = Bo(t.doc, i, a, C.empty);
    if (!c || c.from != i || (c instanceof Ie && c.slice.size >= a - i)) return !1;
    if (n) {
      let d = t.tr.step(c);
      (d.setSelection(T.create(d.doc, i)), n(d.scrollIntoView()));
    }
    return !0;
  }
  function Rr(t, e, n = !1) {
    for (let r = t; r; r = e == 'start' ? r.firstChild : r.lastChild) {
      if (r.isTextblock) return !0;
      if (n && r.childCount != 1) return !1;
    }
    return !1;
  }
  var Bc = (t, e, n) => {
    let { $head: r, empty: o } = t.selection,
      i = r;
    if (!o) return !1;
    if (r.parent.isTextblock) {
      if (n ? !n.endOfTextblock('backward', t) : r.parentOffset > 0) return !1;
      i = $c(r);
    }
    let s = i && i.nodeBefore;
    return !s || !N.isSelectable(s)
      ? !1
      : (e && e(t.tr.setSelection(N.create(t.doc, i.pos - s.nodeSize)).scrollIntoView()), !0);
  };
  function $c(t) {
    if (!t.parent.type.spec.isolating)
      for (let e = t.depth - 1; e >= 0; e--) {
        if (t.index(e) > 0) return t.doc.resolve(t.before(e + 1));
        if (t.node(e).type.spec.isolating) break;
      }
    return null;
  }
  function vp(t, e) {
    let { $cursor: n } = t.selection;
    return !n || (e ? !e.endOfTextblock('forward', t) : n.parentOffset < n.parent.content.size)
      ? null
      : n;
  }
  var zc = (t, e, n) => {
      let r = vp(t, n);
      if (!r) return !1;
      let o = Hc(r);
      if (!o) return !1;
      let i = o.nodeAfter;
      if (Op(t, o, e, 1)) return !0;
      if (r.parent.content.size == 0 && (Rr(i, 'start') || N.isSelectable(i))) {
        let s = Bo(t.doc, r.before(), r.after(), C.empty);
        if (s && s.slice.size < s.to - s.from) {
          if (e) {
            let l = t.tr.step(s);
            (l.setSelection(
              Rr(i, 'start')
                ? D.findFrom(l.doc.resolve(l.mapping.map(o.pos)), 1)
                : N.create(l.doc, l.mapping.map(o.pos))
            ),
              e(l.scrollIntoView()));
          }
          return !0;
        }
      }
      return i.isAtom && o.depth == r.depth - 1
        ? (e && e(t.tr.delete(o.pos, o.pos + i.nodeSize).scrollIntoView()), !0)
        : !1;
    },
    Uc = (t, e, n) => {
      let { $head: r, empty: o } = t.selection,
        i = r;
      if (!o) return !1;
      if (r.parent.isTextblock) {
        if (n ? !n.endOfTextblock('forward', t) : r.parentOffset < r.parent.content.size) return !1;
        i = Hc(r);
      }
      let s = i && i.nodeAfter;
      return !s || !N.isSelectable(s)
        ? !1
        : (e && e(t.tr.setSelection(N.create(t.doc, i.pos)).scrollIntoView()), !0);
    };
  function Hc(t) {
    if (!t.parent.type.spec.isolating)
      for (let e = t.depth - 1; e >= 0; e--) {
        let n = t.node(e);
        if (t.index(e) + 1 < n.childCount) return t.doc.resolve(t.after(e + 1));
        if (n.type.spec.isolating) break;
      }
    return null;
  }
  var Ep = (t, e) => {
      let n = t.selection,
        r = n instanceof N,
        o;
      if (r) {
        if (n.node.isTextblock || !ot(t.doc, n.from)) return !1;
        o = n.from;
      } else if (((o = jn(t.doc, n.from, -1)), o == null)) return !1;
      if (e) {
        let i = t.tr.join(o);
        (r && i.setSelection(N.create(i.doc, o - t.doc.resolve(o).nodeBefore.nodeSize)),
          e(i.scrollIntoView()));
      }
      return !0;
    },
    Ap = (t, e) => {
      let n = t.selection,
        r;
      if (n instanceof N) {
        if (n.node.isTextblock || !ot(t.doc, n.to)) return !1;
        r = n.to;
      } else if (((r = jn(t.doc, n.to, 1)), r == null)) return !1;
      return (e && e(t.tr.join(r).scrollIntoView()), !0);
    },
    Np = (t, e) => {
      let { $from: n, $to: r } = t.selection,
        o = n.blockRange(r),
        i = o && Kt(o);
      return i == null ? !1 : (e && e(t.tr.lift(o, i).scrollIntoView()), !0);
    },
    Fc = (t, e) => {
      let { $head: n, $anchor: r } = t.selection;
      return !n.parent.type.spec.code || !n.sameParent(r)
        ? !1
        : (e &&
            e(
              t.tr
                .insertText(
                  `
`
                )
                .scrollIntoView()
            ),
          !0);
    };
  function Vc(t) {
    for (let e = 0; e < t.edgeCount; e++) {
      let { type: n } = t.edge(e);
      if (n.isTextblock && !n.hasRequiredAttrs()) return n;
    }
    return null;
  }
  var Wc = (t, e) => {
      let { $head: n, $anchor: r } = t.selection;
      if (!n.parent.type.spec.code || !n.sameParent(r)) return !1;
      let o = n.node(-1),
        i = n.indexAfter(-1),
        s = Vc(o.contentMatchAt(i));
      if (!s || !o.canReplaceWith(i, i, s)) return !1;
      if (e) {
        let l = n.after(),
          a = t.tr.replaceWith(l, l, s.createAndFill());
        (a.setSelection(D.near(a.doc.resolve(l), 1)), e(a.scrollIntoView()));
      }
      return !0;
    },
    jc = (t, e) => {
      let n = t.selection,
        { $from: r, $to: o } = n;
      if (n instanceof Se || r.parent.inlineContent || o.parent.inlineContent) return !1;
      let i = Vc(o.parent.contentMatchAt(o.indexAfter()));
      if (!i || !i.isTextblock) return !1;
      if (e) {
        let s = (!r.parentOffset && o.index() < o.parent.childCount ? r : o).pos,
          l = t.tr.insert(s, i.createAndFill());
        (l.setSelection(T.create(l.doc, s + 1)), e(l.scrollIntoView()));
      }
      return !0;
    },
    Kc = (t, e) => {
      let { $cursor: n } = t.selection;
      if (!n || n.parent.content.size) return !1;
      if (n.depth > 1 && n.after() != n.end(-1)) {
        let i = n.before();
        if (et(t.doc, i)) return (e && e(t.tr.split(i).scrollIntoView()), !0);
      }
      let r = n.blockRange(),
        o = r && Kt(r);
      return o == null ? !1 : (e && e(t.tr.lift(r, o).scrollIntoView()), !0);
    };
  function Sk(t) {
    return (e, n) => {
      let { $from: r, $to: o } = e.selection;
      if (e.selection instanceof N && e.selection.node.isBlock)
        return !r.parentOffset || !et(e.doc, r.pos)
          ? !1
          : (n && n(e.tr.split(r.pos).scrollIntoView()), !0);
      if (!r.depth) return !1;
      let i = [],
        s,
        l,
        a = !1,
        c = !1;
      for (let h = r.depth; ; h--)
        if (r.node(h).isBlock) {
          ((a = r.end(h) == r.pos + (r.depth - h)),
            (c = r.start(h) == r.pos - (r.depth - h)),
            (l = Vc(r.node(h - 1).contentMatchAt(r.indexAfter(h - 1)))));
          let m = t && t(o.parent, a, r);
          (i.unshift(m || (a && l ? { type: l } : null)), (s = h));
          break;
        } else {
          if (h == 1) return !1;
          i.unshift(null);
        }
      let d = e.tr;
      (e.selection instanceof T || e.selection instanceof Se) && d.deleteSelection();
      let u = d.mapping.map(r.pos),
        f = et(d.doc, u, i.length, i);
      if ((f || ((i[0] = l ? { type: l } : null), (f = et(d.doc, u, i.length, i))), !f)) return !1;
      if ((d.split(u, i.length, i), !a && c && r.node(s).type != l)) {
        let h = d.mapping.map(r.before(s)),
          p = d.doc.resolve(h);
        l &&
          r.node(s - 1).canReplaceWith(p.index(), p.index() + 1, l) &&
          d.setNodeMarkup(d.mapping.map(r.before(s)), l);
      }
      return (n && n(d.scrollIntoView()), !0);
    };
  }
  var Ck = Sk();
  var Ip = (t, e) => {
      let { $from: n, to: r } = t.selection,
        o,
        i = n.sharedDepth(r);
      return i == 0 ? !1 : ((o = n.before(i)), e && e(t.tr.setSelection(N.create(t.doc, o))), !0);
    },
    Mk = (t, e) => (e && e(t.tr.setSelection(new Se(t.doc))), !0);
  function Tk(t, e, n) {
    let r = e.nodeBefore,
      o = e.nodeAfter,
      i = e.index();
    return !r || !o || !r.type.compatibleContent(o.type)
      ? !1
      : !r.content.size && e.parent.canReplace(i - 1, i)
        ? (n && n(t.tr.delete(e.pos - r.nodeSize, e.pos).scrollIntoView()), !0)
        : !e.parent.canReplace(i, i + 1) || !(o.isTextblock || ot(t.doc, e.pos))
          ? !1
          : (n && n(t.tr.join(e.pos).scrollIntoView()), !0);
  }
  function Op(t, e, n, r) {
    let o = e.nodeBefore,
      i = e.nodeAfter,
      s,
      l,
      a = o.type.spec.isolating || i.type.spec.isolating;
    if (!a && Tk(t, e, n)) return !0;
    let c = !a && e.parent.canReplace(e.index(), e.index() + 1);
    if (
      c &&
      (s = (l = o.contentMatchAt(o.childCount)).findWrapping(i.type)) &&
      l.matchType(s[0] || i.type).validEnd
    ) {
      if (n) {
        let h = e.pos + i.nodeSize,
          p = w.empty;
        for (let y = s.length - 1; y >= 0; y--) p = w.from(s[y].create(null, p));
        p = w.from(o.copy(p));
        let m = t.tr.step(new ae(e.pos - 1, h, e.pos, h, new C(p, 1, 0), s.length, !0)),
          g = m.doc.resolve(h + 2 * s.length);
        (g.nodeAfter && g.nodeAfter.type == o.type && ot(m.doc, g.pos) && m.join(g.pos),
          n(m.scrollIntoView()));
      }
      return !0;
    }
    let d = i.type.spec.isolating || (r > 0 && a) ? null : D.findFrom(e, 1),
      u = d && d.$from.blockRange(d.$to),
      f = u && Kt(u);
    if (f != null && f >= e.depth) return (n && n(t.tr.lift(u, f).scrollIntoView()), !0);
    if (c && Rr(i, 'start', !0) && Rr(o, 'end')) {
      let h = o,
        p = [];
      for (; p.push(h), !h.isTextblock; ) h = h.lastChild;
      let m = i,
        g = 1;
      for (; !m.isTextblock; m = m.firstChild) g++;
      if (h.canReplace(h.childCount, h.childCount, m.content)) {
        if (n) {
          let y = w.empty;
          for (let x = p.length - 1; x >= 0; x--) y = w.from(p[x].copy(y));
          let b = t.tr.step(
            new ae(
              e.pos - p.length,
              e.pos + i.nodeSize,
              e.pos + g,
              e.pos + i.nodeSize - g,
              new C(y, p.length, 0),
              0,
              !0
            )
          );
          n(b.scrollIntoView());
        }
        return !0;
      }
    }
    return !1;
  }
  function Dp(t) {
    return function (e, n) {
      let r = e.selection,
        o = t < 0 ? r.$from : r.$to,
        i = o.depth;
      for (; o.node(i).isInline; ) {
        if (!i) return !1;
        i--;
      }
      return o.node(i).isTextblock
        ? (n && n(e.tr.setSelection(T.create(e.doc, t < 0 ? o.start(i) : o.end(i)))), !0)
        : !1;
    };
  }
  var qc = Dp(-1),
    Yc = Dp(1);
  function Rp(t, e = null) {
    return function (n, r) {
      let { $from: o, $to: i } = n.selection,
        s = o.blockRange(i),
        l = s && Ir(s, t, e);
      return l ? (r && r(n.tr.wrap(s, l).scrollIntoView()), !0) : !1;
    };
  }
  function Jc(t, e = null) {
    return function (n, r) {
      let o = !1;
      for (let i = 0; i < n.selection.ranges.length && !o; i++) {
        let {
          $from: { pos: s },
          $to: { pos: l },
        } = n.selection.ranges[i];
        n.doc.nodesBetween(s, l, (a, c) => {
          if (o) return !1;
          if (!(!a.isTextblock || a.hasMarkup(t, e)))
            if (a.type == t) o = !0;
            else {
              let d = n.doc.resolve(c),
                u = d.index();
              o = d.parent.canReplaceWith(u, u + 1, t);
            }
        });
      }
      if (!o) return !1;
      if (r) {
        let i = n.tr;
        for (let s = 0; s < n.selection.ranges.length; s++) {
          let {
            $from: { pos: l },
            $to: { pos: a },
          } = n.selection.ranges[s];
          i.setBlockType(l, a, t, e);
        }
        r(i.scrollIntoView());
      }
      return !0;
    };
  }
  function Gc(...t) {
    return function (e, n, r) {
      for (let o = 0; o < t.length; o++) if (t[o](e, n, r)) return !0;
      return !1;
    };
  }
  var Pc = Gc(ws, _c, Bc),
    kp = Gc(ws, zc, Uc),
    gn = {
      Enter: Gc(Fc, jc, Kc, Ck),
      'Mod-Enter': Wc,
      Backspace: Pc,
      'Mod-Backspace': Pc,
      'Shift-Backspace': Pc,
      Delete: kp,
      'Mod-Delete': kp,
      'Mod-a': Mk,
    },
    vk = {
      'Ctrl-h': gn.Backspace,
      'Alt-Backspace': gn['Mod-Backspace'],
      'Ctrl-d': gn.Delete,
      'Ctrl-Alt-Backspace': gn['Mod-Delete'],
      'Alt-Delete': gn['Mod-Delete'],
      'Alt-d': gn['Mod-Delete'],
      'Ctrl-a': qc,
      'Ctrl-e': Yc,
    };
  for (let t in gn) vk[t] = gn[t];
  var oO =
    typeof navigator < 'u'
      ? /Mac|iP(hone|[oa]d)/.test(navigator.platform)
      : typeof os < 'u' && os.platform
        ? os.platform() == 'darwin'
        : !1;
  function Lp(t, e = null) {
    return function (n, r) {
      let { $from: o, $to: i } = n.selection,
        s = o.blockRange(i);
      if (!s) return !1;
      let l = r ? n.tr : null;
      return Ek(l, s, t, e) ? (r && r(l.scrollIntoView()), !0) : !1;
    };
  }
  function Ek(t, e, n, r = null) {
    let o = !1,
      i = e,
      s = e.$from.doc;
    if (e.depth >= 2 && e.$from.node(e.depth - 1).type.compatibleContent(n) && e.startIndex == 0) {
      if (e.$from.index(e.depth - 1) == 0) return !1;
      let a = s.resolve(e.start - 2);
      ((i = new Vn(a, a, e.depth)),
        e.endIndex < e.parent.childCount &&
          (e = new Vn(e.$from, s.resolve(e.$to.end(e.depth)), e.depth)),
        (o = !0));
    }
    let l = Ir(i, n, r, e);
    return l ? (t && Ak(t, e, l, o, n), !0) : !1;
  }
  function Ak(t, e, n, r, o) {
    let i = w.empty;
    for (let d = n.length - 1; d >= 0; d--) i = w.from(n[d].type.create(n[d].attrs, i));
    t.step(new ae(e.start - (r ? 2 : 0), e.end, e.start, e.end, new C(i, 0, 0), n.length, !0));
    let s = 0;
    for (let d = 0; d < n.length; d++) n[d].type == o && (s = d + 1);
    let l = n.length - s,
      a = e.start + n.length - (r ? 2 : 0),
      c = e.parent;
    for (let d = e.startIndex, u = e.endIndex, f = !0; d < u; d++, f = !1)
      (!f && et(t.doc, a, l) && (t.split(a, l), (a += 2 * l)), (a += c.child(d).nodeSize));
    return t;
  }
  function Pp(t) {
    return function (e, n) {
      let { $from: r, $to: o } = e.selection,
        i = r.blockRange(o, (s) => s.childCount > 0 && s.firstChild.type == t);
      return i ? (n ? (r.node(i.depth - 1).type == t ? Nk(e, n, t, i) : Ik(e, n, i)) : !0) : !1;
    };
  }
  function Nk(t, e, n, r) {
    let o = t.tr,
      i = r.end,
      s = r.$to.end(r.depth);
    i < s &&
      (o.step(new ae(i - 1, s, i, s, new C(w.from(n.create(null, r.parent.copy())), 1, 0), 1, !0)),
      (r = new Vn(o.doc.resolve(r.$from.pos), o.doc.resolve(s), r.depth)));
    let l = Kt(r);
    if (l == null) return !1;
    o.lift(r, l);
    let a = o.doc.resolve(o.mapping.map(i, -1) - 1);
    return (
      ot(o.doc, a.pos) && a.nodeBefore.type == a.nodeAfter.type && o.join(a.pos),
      e(o.scrollIntoView()),
      !0
    );
  }
  function Ik(t, e, n) {
    let r = t.tr,
      o = n.parent;
    for (let h = n.end, p = n.endIndex - 1, m = n.startIndex; p > m; p--)
      ((h -= o.child(p).nodeSize), r.delete(h - 1, h + 1));
    let i = r.doc.resolve(n.start),
      s = i.nodeAfter;
    if (r.mapping.map(n.end) != n.start + i.nodeAfter.nodeSize) return !1;
    let l = n.startIndex == 0,
      a = n.endIndex == o.childCount,
      c = i.node(-1),
      d = i.index(-1);
    if (!c.canReplace(d + (l ? 0 : 1), d + 1, s.content.append(a ? w.empty : w.from(o)))) return !1;
    let u = i.pos,
      f = u + s.nodeSize;
    return (
      r.step(
        new ae(
          u - (l ? 1 : 0),
          f + (a ? 1 : 0),
          u + 1,
          f - 1,
          new C(
            (l ? w.empty : w.from(o.copy(w.empty))).append(a ? w.empty : w.from(o.copy(w.empty))),
            l ? 0 : 1,
            a ? 0 : 1
          ),
          l ? 0 : 1
        )
      ),
      e(r.scrollIntoView()),
      !0
    );
  }
  function _p(t) {
    return function (e, n) {
      let { $from: r, $to: o } = e.selection,
        i = r.blockRange(o, (c) => c.childCount > 0 && c.firstChild.type == t);
      if (!i) return !1;
      let s = i.startIndex;
      if (s == 0) return !1;
      let l = i.parent,
        a = l.child(s - 1);
      if (a.type != t) return !1;
      if (n) {
        let c = a.lastChild && a.lastChild.type == l.type,
          d = w.from(c ? t.create() : null),
          u = new C(w.from(t.create(null, w.from(l.type.create(null, d)))), c ? 3 : 1, 0),
          f = i.start,
          h = i.end;
        n(e.tr.step(new ae(f - (c ? 3 : 1), h, f, h, u, 1, !0)).scrollIntoView());
      }
      return !0;
    };
  }
  var Ce = function (t) {
      for (var e = 0; ; e++) if (((t = t.previousSibling), !t)) return e;
    },
    $r = function (t) {
      let e = t.assignedSlot || t.parentNode;
      return e && e.nodeType == 11 ? e.host : e;
    },
    nd = null,
    Yt = function (t, e, n) {
      let r = nd || (nd = document.createRange());
      return (r.setEnd(t, n ?? t.nodeValue.length), r.setStart(t, e || 0), r);
    },
    Ok = function () {
      nd = null;
    },
    Zn = function (t, e, n, r) {
      return n && (Bp(t, e, n, r, -1) || Bp(t, e, n, r, 1));
    },
    Dk = /^(img|br|input|textarea|hr)$/i;
  function Bp(t, e, n, r, o) {
    for (var i; ; ) {
      if (t == n && e == r) return !0;
      if (e == (o < 0 ? 0 : st(t))) {
        let s = t.parentNode;
        if (!s || s.nodeType != 1 || Ko(t) || Dk.test(t.nodeName) || t.contentEditable == 'false')
          return !1;
        ((e = Ce(t) + (o < 0 ? 0 : 1)), (t = s));
      } else if (t.nodeType == 1) {
        let s = t.childNodes[e + (o < 0 ? -1 : 0)];
        if (s.nodeType == 1 && s.contentEditable == 'false')
          if (!((i = s.pmViewDesc) === null || i === void 0) && i.ignoreForSelection) e += o;
          else return !1;
        else ((t = s), (e = o < 0 ? st(t) : 0));
      } else return !1;
    }
  }
  function st(t) {
    return t.nodeType == 3 ? t.nodeValue.length : t.childNodes.length;
  }
  function Rk(t, e) {
    for (;;) {
      if (t.nodeType == 3 && e) return t;
      if (t.nodeType == 1 && e > 0) {
        if (t.contentEditable == 'false') return null;
        ((t = t.childNodes[e - 1]), (e = st(t)));
      } else if (t.parentNode && !Ko(t)) ((e = Ce(t)), (t = t.parentNode));
      else return null;
    }
  }
  function Lk(t, e) {
    for (;;) {
      if (t.nodeType == 3 && e < t.nodeValue.length) return t;
      if (t.nodeType == 1 && e < t.childNodes.length) {
        if (t.contentEditable == 'false') return null;
        ((t = t.childNodes[e]), (e = 0));
      } else if (t.parentNode && !Ko(t)) ((e = Ce(t) + 1), (t = t.parentNode));
      else return null;
    }
  }
  function Pk(t, e, n) {
    for (let r = e == 0, o = e == st(t); r || o; ) {
      if (t == n) return !0;
      let i = Ce(t);
      if (((t = t.parentNode), !t)) return !1;
      ((r = r && i == 0), (o = o && i == st(t)));
    }
  }
  function Ko(t) {
    let e;
    for (let n = t; n && !(e = n.pmViewDesc); n = n.parentNode);
    return e && e.node && e.node.isBlock && (e.dom == t || e.contentDOM == t);
  }
  var Is = function (t) {
    return t.focusNode && Zn(t.focusNode, t.focusOffset, t.anchorNode, t.anchorOffset);
  };
  function qn(t, e) {
    let n = document.createEvent('Event');
    return (n.initEvent('keydown', !0, !0), (n.keyCode = t), (n.key = n.code = e), n);
  }
  function _k(t) {
    let e = t.activeElement;
    for (; e && e.shadowRoot; ) e = e.shadowRoot.activeElement;
    return e;
  }
  function Bk(t, e, n) {
    if (t.caretPositionFromPoint)
      try {
        let r = t.caretPositionFromPoint(e, n);
        if (r) return { node: r.offsetNode, offset: Math.min(st(r.offsetNode), r.offset) };
      } catch {}
    if (t.caretRangeFromPoint) {
      let r = t.caretRangeFromPoint(e, n);
      if (r)
        return { node: r.startContainer, offset: Math.min(st(r.startContainer), r.startOffset) };
    }
  }
  var Ct = typeof navigator < 'u' ? navigator : null,
    $p = typeof document < 'u' ? document : null,
    Sn = (Ct && Ct.userAgent) || '',
    rd = /Edge\/(\d+)/.exec(Sn),
    gm = /MSIE \d/.exec(Sn),
    od = /Trident\/(?:[7-9]|\d{2,})\..*rv:(\d+)/.exec(Sn),
    Ke = !!(gm || od || rd),
    xn = gm ? document.documentMode : od ? +od[1] : rd ? +rd[1] : 0,
    lt = !Ke && /gecko\/(\d+)/i.test(Sn);
  lt && +(/Firefox\/(\d+)/.exec(Sn) || [0, 0])[1];
  var id = !Ke && /Chrome\/(\d+)/.exec(Sn),
    we = !!id,
    ym = id ? +id[1] : 0,
    De = !Ke && !!Ct && /Apple Computer/.test(Ct.vendor),
    zr = De && (/Mobile\/\w+/.test(Sn) || (!!Ct && Ct.maxTouchPoints > 2)),
    it = zr || (Ct ? /Mac/.test(Ct.platform) : !1),
    bm = Ct ? /Win/.test(Ct.platform) : !1,
    Jt = /Android \d/.test(Sn),
    qo = !!$p && 'webkitFontSmoothing' in $p.documentElement.style,
    $k = qo ? +(/\bAppleWebKit\/(\d+)/.exec(navigator.userAgent) || [0, 0])[1] : 0;
  function zk(t) {
    let e = t.defaultView && t.defaultView.visualViewport;
    return e
      ? { left: 0, right: e.width, top: 0, bottom: e.height }
      : {
          left: 0,
          right: t.documentElement.clientWidth,
          top: 0,
          bottom: t.documentElement.clientHeight,
        };
  }
  function qt(t, e) {
    return typeof t == 'number' ? t : t[e];
  }
  function Uk(t) {
    let e = t.getBoundingClientRect(),
      n = e.width / t.offsetWidth || 1,
      r = e.height / t.offsetHeight || 1;
    return {
      left: e.left,
      right: e.left + t.clientWidth * n,
      top: e.top,
      bottom: e.top + t.clientHeight * r,
    };
  }
  function zp(t, e, n) {
    let r = t.someProp('scrollThreshold') || 0,
      o = t.someProp('scrollMargin') || 5,
      i = t.dom.ownerDocument;
    for (let s = n || t.dom; s; ) {
      if (s.nodeType != 1) {
        s = $r(s);
        continue;
      }
      let l = s,
        a = l == i.body,
        c = a ? zk(i) : Uk(l),
        d = 0,
        u = 0;
      if (
        (e.top < c.top + qt(r, 'top')
          ? (u = -(c.top - e.top + qt(o, 'top')))
          : e.bottom > c.bottom - qt(r, 'bottom') &&
            (u =
              e.bottom - e.top > c.bottom - c.top
                ? e.top + qt(o, 'top') - c.top
                : e.bottom - c.bottom + qt(o, 'bottom')),
        e.left < c.left + qt(r, 'left')
          ? (d = -(c.left - e.left + qt(o, 'left')))
          : e.right > c.right - qt(r, 'right') && (d = e.right - c.right + qt(o, 'right')),
        d || u)
      )
        if (a) i.defaultView.scrollBy(d, u);
        else {
          let h = l.scrollLeft,
            p = l.scrollTop;
          (u && (l.scrollTop += u), d && (l.scrollLeft += d));
          let m = l.scrollLeft - h,
            g = l.scrollTop - p;
          e = { left: e.left - m, top: e.top - g, right: e.right - m, bottom: e.bottom - g };
        }
      let f = a ? 'fixed' : getComputedStyle(s).position;
      if (/^(fixed|sticky)$/.test(f)) break;
      s = f == 'absolute' ? s.offsetParent : $r(s);
    }
  }
  function Hk(t) {
    let e = t.dom.getBoundingClientRect(),
      n = Math.max(0, e.top),
      r,
      o;
    for (let i = (e.left + e.right) / 2, s = n + 1; s < Math.min(innerHeight, e.bottom); s += 5) {
      let l = t.root.elementFromPoint(i, s);
      if (!l || l == t.dom || !t.dom.contains(l)) continue;
      let a = l.getBoundingClientRect();
      if (a.top >= n - 20) {
        ((r = l), (o = a.top));
        break;
      }
    }
    return { refDOM: r, refTop: o, stack: wm(t.dom) };
  }
  function wm(t) {
    let e = [],
      n = t.ownerDocument;
    for (
      let r = t;
      r && (e.push({ dom: r, top: r.scrollTop, left: r.scrollLeft }), t != n);
      r = $r(r)
    );
    return e;
  }
  function Fk({ refDOM: t, refTop: e, stack: n }) {
    let r = t ? t.getBoundingClientRect().top : 0;
    xm(n, r == 0 ? 0 : r - e);
  }
  function xm(t, e) {
    for (let n = 0; n < t.length; n++) {
      let { dom: r, top: o, left: i } = t[n];
      (r.scrollTop != o + e && (r.scrollTop = o + e), r.scrollLeft != i && (r.scrollLeft = i));
    }
  }
  var Lr = null;
  function Vk(t) {
    if (t.setActive) return t.setActive();
    if (Lr) return t.focus(Lr);
    let e = wm(t);
    (t.focus(
      Lr == null
        ? {
            get preventScroll() {
              return ((Lr = { preventScroll: !0 }), !0);
            },
          }
        : void 0
    ),
      Lr || ((Lr = !1), xm(e, 0)));
  }
  function km(t, e) {
    let n,
      r = 2e8,
      o,
      i = 0,
      s = e.top,
      l = e.top,
      a,
      c;
    for (let d = t.firstChild, u = 0; d; d = d.nextSibling, u++) {
      let f;
      if (d.nodeType == 1) f = d.getClientRects();
      else if (d.nodeType == 3) f = Yt(d).getClientRects();
      else continue;
      for (let h = 0; h < f.length; h++) {
        let p = f[h];
        if (p.top <= s && p.bottom >= l) {
          ((s = Math.max(p.bottom, s)), (l = Math.min(p.top, l)));
          let m = p.left > e.left ? p.left - e.left : p.right < e.left ? e.left - p.right : 0;
          if (m < r) {
            ((n = d),
              (r = m),
              (o =
                m && n.nodeType == 3
                  ? { left: p.right < e.left ? p.right : p.left, top: e.top }
                  : e),
              d.nodeType == 1 && m && (i = u + (e.left >= (p.left + p.right) / 2 ? 1 : 0)));
            continue;
          }
        } else
          p.top > e.top &&
            !a &&
            p.left <= e.left &&
            p.right >= e.left &&
            ((a = d), (c = { left: Math.max(p.left, Math.min(p.right, e.left)), top: p.top }));
        !n &&
          ((e.left >= p.right && e.top >= p.top) || (e.left >= p.left && e.top >= p.bottom)) &&
          (i = u + 1);
      }
    }
    return (
      !n && a && ((n = a), (o = c), (r = 0)),
      n && n.nodeType == 3
        ? Wk(n, o)
        : !n || (r && n.nodeType == 1)
          ? { node: t, offset: i }
          : km(n, o)
    );
  }
  function Wk(t, e) {
    let n = t.nodeValue.length,
      r = document.createRange(),
      o;
    for (let i = 0; i < n; i++) {
      (r.setEnd(t, i + 1), r.setStart(t, i));
      let s = yn(r, 1);
      if (s.top != s.bottom && xd(e, s)) {
        o = { node: t, offset: i + (e.left >= (s.left + s.right) / 2 ? 1 : 0) };
        break;
      }
    }
    return (r.detach(), o || { node: t, offset: 0 });
  }
  function xd(t, e) {
    return (
      t.left >= e.left - 1 && t.left <= e.right + 1 && t.top >= e.top - 1 && t.top <= e.bottom + 1
    );
  }
  function jk(t, e) {
    let n = t.parentNode;
    return n && /^li$/i.test(n.nodeName) && e.left < t.getBoundingClientRect().left ? n : t;
  }
  function Kk(t, e, n) {
    let { node: r, offset: o } = km(e, n),
      i = -1;
    if (r.nodeType == 1 && !r.firstChild) {
      let s = r.getBoundingClientRect();
      i = s.left != s.right && n.left > (s.left + s.right) / 2 ? 1 : -1;
    }
    return t.docView.posFromDOM(r, o, i);
  }
  function qk(t, e, n, r) {
    let o = -1;
    for (let i = e, s = !1; i != t.dom; ) {
      let l = t.docView.nearestDesc(i, !0),
        a;
      if (!l) return null;
      if (
        l.dom.nodeType == 1 &&
        ((l.node.isBlock && l.parent) || !l.contentDOM) &&
        ((a = l.dom.getBoundingClientRect()).width || a.height) &&
        (l.node.isBlock &&
          l.parent &&
          !/^T(R|BODY|HEAD|FOOT)$/.test(l.dom.nodeName) &&
          ((!s && a.left > r.left) || a.top > r.top
            ? (o = l.posBefore)
            : ((!s && a.right < r.left) || a.bottom < r.top) && (o = l.posAfter),
          (s = !0)),
        !l.contentDOM && o < 0 && !l.node.isText)
      )
        return (l.node.isBlock ? r.top < (a.top + a.bottom) / 2 : r.left < (a.left + a.right) / 2)
          ? l.posBefore
          : l.posAfter;
      i = l.dom.parentNode;
    }
    return o > -1 ? o : t.docView.posFromDOM(e, n, -1);
  }
  function Sm(t, e, n) {
    let r = t.childNodes.length;
    if (r && n.top < n.bottom)
      for (
        let o = Math.max(
            0,
            Math.min(r - 1, Math.floor((r * (e.top - n.top)) / (n.bottom - n.top)) - 2)
          ),
          i = o;
        ;
      ) {
        let s = t.childNodes[i];
        if (s.nodeType == 1) {
          let l = s.getClientRects();
          for (let a = 0; a < l.length; a++) {
            let c = l[a];
            if (xd(e, c)) return Sm(s, e, c);
          }
        }
        if ((i = (i + 1) % r) == o) break;
      }
    return t;
  }
  function Yk(t, e) {
    let n = t.dom.ownerDocument,
      r,
      o = 0,
      i = Bk(n, e.left, e.top);
    i && ({ node: r, offset: o } = i);
    let s = (t.root.elementFromPoint ? t.root : n).elementFromPoint(e.left, e.top),
      l;
    if (!s || !t.dom.contains(s.nodeType != 1 ? s.parentNode : s)) {
      let c = t.dom.getBoundingClientRect();
      if (!xd(e, c) || ((s = Sm(t.dom, e, c)), !s)) return null;
    }
    if (De) for (let c = s; r && c; c = $r(c)) c.draggable && (r = void 0);
    if (((s = jk(s, e)), r)) {
      if (
        lt &&
        r.nodeType == 1 &&
        ((o = Math.min(o, r.childNodes.length)), o < r.childNodes.length)
      ) {
        let d = r.childNodes[o],
          u;
        d.nodeName == 'IMG' &&
          (u = d.getBoundingClientRect()).right <= e.left &&
          u.bottom > e.top &&
          o++;
      }
      let c;
      (qo &&
        o &&
        r.nodeType == 1 &&
        (c = r.childNodes[o - 1]).nodeType == 1 &&
        c.contentEditable == 'false' &&
        c.getBoundingClientRect().top >= e.top &&
        o--,
        r == t.dom &&
        o == r.childNodes.length - 1 &&
        r.lastChild.nodeType == 1 &&
        e.top > r.lastChild.getBoundingClientRect().bottom
          ? (l = t.state.doc.content.size)
          : (o == 0 || r.nodeType != 1 || r.childNodes[o - 1].nodeName != 'BR') &&
            (l = qk(t, r, o, e)));
    }
    l == null && (l = Kk(t, s, e));
    let a = t.docView.nearestDesc(s, !0);
    return { pos: l, inside: a ? a.posAtStart - a.border : -1 };
  }
  function Up(t) {
    return t.top < t.bottom || t.left < t.right;
  }
  function yn(t, e) {
    let n = t.getClientRects();
    if (n.length) {
      let r = n[e < 0 ? 0 : n.length - 1];
      if (Up(r)) return r;
    }
    return Array.prototype.find.call(n, Up) || t.getBoundingClientRect();
  }
  var Jk = /[\u0590-\u05f4\u0600-\u06ff\u0700-\u08ac]/;
  function Cm(t, e, n) {
    let { node: r, offset: o, atom: i } = t.docView.domFromPos(e, n < 0 ? -1 : 1),
      s = qo || lt;
    if (r.nodeType == 3)
      if (s && (Jk.test(r.nodeValue) || (n < 0 ? !o : o == r.nodeValue.length))) {
        let a = yn(Yt(r, o, o), n);
        if (lt && o && /\s/.test(r.nodeValue[o - 1]) && o < r.nodeValue.length) {
          let c = yn(Yt(r, o - 1, o - 1), -1);
          if (c.top == a.top) {
            let d = yn(Yt(r, o, o + 1), -1);
            if (d.top != a.top) return zo(d, d.left < c.left);
          }
        }
        return a;
      } else {
        let a = o,
          c = o,
          d = n < 0 ? 1 : -1;
        return (
          n < 0 && !o
            ? (c++, (d = -1))
            : n >= 0 && o == r.nodeValue.length
              ? (a--, (d = 1))
              : n < 0
                ? a--
                : c++,
          zo(yn(Yt(r, a, c), d), d < 0)
        );
      }
    if (!t.state.doc.resolve(e - (i || 0)).parent.inlineContent) {
      if (i == null && o && (n < 0 || o == st(r))) {
        let a = r.childNodes[o - 1];
        if (a.nodeType == 1) return Xc(a.getBoundingClientRect(), !1);
      }
      if (i == null && o < st(r)) {
        let a = r.childNodes[o];
        if (a.nodeType == 1) return Xc(a.getBoundingClientRect(), !0);
      }
      return Xc(r.getBoundingClientRect(), n >= 0);
    }
    if (i == null && o && (n < 0 || o == st(r))) {
      let a = r.childNodes[o - 1],
        c =
          a.nodeType == 3
            ? Yt(a, st(a) - (s ? 0 : 1))
            : a.nodeType == 1 && (a.nodeName != 'BR' || !a.nextSibling)
              ? a
              : null;
      if (c) return zo(yn(c, 1), !1);
    }
    if (i == null && o < st(r)) {
      let a = r.childNodes[o];
      for (; a.pmViewDesc && a.pmViewDesc.ignoreForCoords; ) a = a.nextSibling;
      let c = a ? (a.nodeType == 3 ? Yt(a, 0, s ? 0 : 1) : a.nodeType == 1 ? a : null) : null;
      if (c) return zo(yn(c, -1), !0);
    }
    return zo(yn(r.nodeType == 3 ? Yt(r) : r, -n), n >= 0);
  }
  function zo(t, e) {
    if (t.width == 0) return t;
    let n = e ? t.left : t.right;
    return { top: t.top, bottom: t.bottom, left: n, right: n };
  }
  function Xc(t, e) {
    if (t.height == 0) return t;
    let n = e ? t.top : t.bottom;
    return { top: n, bottom: n, left: t.left, right: t.right };
  }
  function Mm(t, e, n) {
    let r = t.state,
      o = t.root.activeElement;
    (r != e && t.updateState(e), o != t.dom && t.focus());
    try {
      return n();
    } finally {
      (r != e && t.updateState(r), o != t.dom && o && o.focus());
    }
  }
  function Gk(t, e, n) {
    let r = e.selection,
      o = n == 'up' ? r.$from : r.$to;
    return Mm(t, e, () => {
      let { node: i } = t.docView.domFromPos(o.pos, n == 'up' ? -1 : 1);
      for (;;) {
        let l = t.docView.nearestDesc(i, !0);
        if (!l) break;
        if (l.node.isBlock) {
          i = l.contentDOM || l.dom;
          break;
        }
        i = l.dom.parentNode;
      }
      let s = Cm(t, o.pos, 1);
      for (let l = i.firstChild; l; l = l.nextSibling) {
        let a;
        if (l.nodeType == 1) a = l.getClientRects();
        else if (l.nodeType == 3) a = Yt(l, 0, l.nodeValue.length).getClientRects();
        else continue;
        for (let c = 0; c < a.length; c++) {
          let d = a[c];
          if (
            d.bottom > d.top + 1 &&
            (n == 'up'
              ? s.top - d.top > (d.bottom - s.top) * 2
              : d.bottom - s.bottom > (s.bottom - d.top) * 2)
          )
            return !1;
        }
      }
      return !0;
    });
  }
  var Xk = /[\u0590-\u08ac]/;
  function Qk(t, e, n) {
    let { $head: r } = e.selection;
    if (!r.parent.isTextblock) return !1;
    let o = r.parentOffset,
      i = !o,
      s = o == r.parent.content.size,
      l = t.domSelection();
    return l
      ? !Xk.test(r.parent.textContent) || !l.modify
        ? n == 'left' || n == 'backward'
          ? i
          : s
        : Mm(t, e, () => {
            let {
                focusNode: a,
                focusOffset: c,
                anchorNode: d,
                anchorOffset: u,
              } = t.domSelectionRange(),
              f = l.caretBidiLevel;
            l.modify('move', n, 'character');
            let h = r.depth ? t.docView.domAfterPos(r.before()) : t.dom,
              { focusNode: p, focusOffset: m } = t.domSelectionRange(),
              g = (p && !h.contains(p.nodeType == 1 ? p : p.parentNode)) || (a == p && c == m);
            try {
              (l.collapse(d, u), a && (a != d || c != u) && l.extend && l.extend(a, c));
            } catch {}
            return (f != null && (l.caretBidiLevel = f), g);
          })
      : r.pos == r.start() || r.pos == r.end();
  }
  var Hp = null,
    Fp = null,
    Vp = !1;
  function Zk(t, e, n) {
    return Hp == e && Fp == n
      ? Vp
      : ((Hp = e), (Fp = n), (Vp = n == 'up' || n == 'down' ? Gk(t, e, n) : Qk(t, e, n)));
  }
  var at = 0,
    Wp = 1,
    Yn = 2,
    Mt = 3,
    er = class {
      constructor(e, n, r, o) {
        ((this.parent = e),
          (this.children = n),
          (this.dom = r),
          (this.contentDOM = o),
          (this.dirty = at),
          (r.pmViewDesc = this));
      }
      matchesWidget(e) {
        return !1;
      }
      matchesMark(e) {
        return !1;
      }
      matchesNode(e, n, r) {
        return !1;
      }
      matchesHack(e) {
        return !1;
      }
      parseRule() {
        return null;
      }
      stopEvent(e) {
        return !1;
      }
      get size() {
        let e = 0;
        for (let n = 0; n < this.children.length; n++) e += this.children[n].size;
        return e;
      }
      get border() {
        return 0;
      }
      destroy() {
        ((this.parent = void 0), this.dom.pmViewDesc == this && (this.dom.pmViewDesc = void 0));
        for (let e = 0; e < this.children.length; e++) this.children[e].destroy();
      }
      posBeforeChild(e) {
        for (let n = 0, r = this.posAtStart; ; n++) {
          let o = this.children[n];
          if (o == e) return r;
          r += o.size;
        }
      }
      get posBefore() {
        return this.parent.posBeforeChild(this);
      }
      get posAtStart() {
        return this.parent ? this.parent.posBeforeChild(this) + this.border : 0;
      }
      get posAfter() {
        return this.posBefore + this.size;
      }
      get posAtEnd() {
        return this.posAtStart + this.size - 2 * this.border;
      }
      localPosFromDOM(e, n, r) {
        if (this.contentDOM && this.contentDOM.contains(e.nodeType == 1 ? e : e.parentNode))
          if (r < 0) {
            let i, s;
            if (e == this.contentDOM) i = e.childNodes[n - 1];
            else {
              for (; e.parentNode != this.contentDOM; ) e = e.parentNode;
              i = e.previousSibling;
            }
            for (; i && !((s = i.pmViewDesc) && s.parent == this); ) i = i.previousSibling;
            return i ? this.posBeforeChild(s) + s.size : this.posAtStart;
          } else {
            let i, s;
            if (e == this.contentDOM) i = e.childNodes[n];
            else {
              for (; e.parentNode != this.contentDOM; ) e = e.parentNode;
              i = e.nextSibling;
            }
            for (; i && !((s = i.pmViewDesc) && s.parent == this); ) i = i.nextSibling;
            return i ? this.posBeforeChild(s) : this.posAtEnd;
          }
        let o;
        if (e == this.dom && this.contentDOM) o = n > Ce(this.contentDOM);
        else if (
          this.contentDOM &&
          this.contentDOM != this.dom &&
          this.dom.contains(this.contentDOM)
        )
          o = e.compareDocumentPosition(this.contentDOM) & 2;
        else if (this.dom.firstChild) {
          if (n == 0)
            for (let i = e; ; i = i.parentNode) {
              if (i == this.dom) {
                o = !1;
                break;
              }
              if (i.previousSibling) break;
            }
          if (o == null && n == e.childNodes.length)
            for (let i = e; ; i = i.parentNode) {
              if (i == this.dom) {
                o = !0;
                break;
              }
              if (i.nextSibling) break;
            }
        }
        return (o ?? r > 0) ? this.posAtEnd : this.posAtStart;
      }
      nearestDesc(e, n = !1) {
        for (let r = !0, o = e; o; o = o.parentNode) {
          let i = this.getDesc(o),
            s;
          if (i && (!n || i.node))
            if (
              r &&
              (s = i.nodeDOM) &&
              !(s.nodeType == 1 ? s.contains(e.nodeType == 1 ? e : e.parentNode) : s == e)
            )
              r = !1;
            else return i;
        }
      }
      getDesc(e) {
        let n = e.pmViewDesc;
        for (let r = n; r; r = r.parent) if (r == this) return n;
      }
      posFromDOM(e, n, r) {
        for (let o = e; o; o = o.parentNode) {
          let i = this.getDesc(o);
          if (i) return i.localPosFromDOM(e, n, r);
        }
        return -1;
      }
      descAt(e) {
        for (let n = 0, r = 0; n < this.children.length; n++) {
          let o = this.children[n],
            i = r + o.size;
          if (r == e && i != r) {
            for (; !o.border && o.children.length; )
              for (let s = 0; s < o.children.length; s++) {
                let l = o.children[s];
                if (l.size) {
                  o = l;
                  break;
                }
              }
            return o;
          }
          if (e < i) return o.descAt(e - r - o.border);
          r = i;
        }
      }
      domFromPos(e, n) {
        if (!this.contentDOM) return { node: this.dom, offset: 0, atom: e + 1 };
        let r = 0,
          o = 0;
        for (let i = 0; r < this.children.length; r++) {
          let s = this.children[r],
            l = i + s.size;
          if (l > e || s instanceof Ss) {
            o = e - i;
            break;
          }
          i = l;
        }
        if (o) return this.children[r].domFromPos(o - this.children[r].border, n);
        for (let i; r && !(i = this.children[r - 1]).size && i instanceof xs && i.side >= 0; r--);
        if (n <= 0) {
          let i,
            s = !0;
          for (
            ;
            (i = r ? this.children[r - 1] : null), !(!i || i.dom.parentNode == this.contentDOM);
            r--, s = !1
          );
          return i && n && s && !i.border && !i.domAtom
            ? i.domFromPos(i.size, n)
            : { node: this.contentDOM, offset: i ? Ce(i.dom) + 1 : 0 };
        } else {
          let i,
            s = !0;
          for (
            ;
            (i = r < this.children.length ? this.children[r] : null),
              !(!i || i.dom.parentNode == this.contentDOM);
            r++, s = !1
          );
          return i && s && !i.border && !i.domAtom
            ? i.domFromPos(0, n)
            : { node: this.contentDOM, offset: i ? Ce(i.dom) : this.contentDOM.childNodes.length };
        }
      }
      parseRange(e, n, r = 0) {
        if (this.children.length == 0)
          return {
            node: this.contentDOM,
            from: e,
            to: n,
            fromOffset: 0,
            toOffset: this.contentDOM.childNodes.length,
          };
        let o = -1,
          i = -1;
        for (let s = r, l = 0; ; l++) {
          let a = this.children[l],
            c = s + a.size;
          if (o == -1 && e <= c) {
            let d = s + a.border;
            if (
              e >= d &&
              n <= c - a.border &&
              a.node &&
              a.contentDOM &&
              this.contentDOM.contains(a.contentDOM)
            )
              return a.parseRange(e, n, d);
            e = s;
            for (let u = l; u > 0; u--) {
              let f = this.children[u - 1];
              if (f.size && f.dom.parentNode == this.contentDOM && !f.emptyChildAt(1)) {
                o = Ce(f.dom) + 1;
                break;
              }
              e -= f.size;
            }
            o == -1 && (o = 0);
          }
          if (o > -1 && (c > n || l == this.children.length - 1)) {
            n = c;
            for (let d = l + 1; d < this.children.length; d++) {
              let u = this.children[d];
              if (u.size && u.dom.parentNode == this.contentDOM && !u.emptyChildAt(-1)) {
                i = Ce(u.dom);
                break;
              }
              n += u.size;
            }
            i == -1 && (i = this.contentDOM.childNodes.length);
            break;
          }
          s = c;
        }
        return { node: this.contentDOM, from: e, to: n, fromOffset: o, toOffset: i };
      }
      emptyChildAt(e) {
        if (this.border || !this.contentDOM || !this.children.length) return !1;
        let n = this.children[e < 0 ? 0 : this.children.length - 1];
        return n.size == 0 || n.emptyChildAt(e);
      }
      domAfterPos(e) {
        let { node: n, offset: r } = this.domFromPos(e, 0);
        if (n.nodeType != 1 || r == n.childNodes.length)
          throw new RangeError('No node after pos ' + e);
        return n.childNodes[r];
      }
      setSelection(e, n, r, o = !1) {
        let i = Math.min(e, n),
          s = Math.max(e, n);
        for (let h = 0, p = 0; h < this.children.length; h++) {
          let m = this.children[h],
            g = p + m.size;
          if (i > p && s < g) return m.setSelection(e - p - m.border, n - p - m.border, r, o);
          p = g;
        }
        let l = this.domFromPos(e, e ? -1 : 1),
          a = n == e ? l : this.domFromPos(n, n ? -1 : 1),
          c = r.root.getSelection(),
          d = r.domSelectionRange(),
          u = !1;
        if ((lt || De) && e == n) {
          let { node: h, offset: p } = l;
          if (h.nodeType == 3) {
            if (
              ((u = !!(
                p &&
                h.nodeValue[p - 1] ==
                  `
`
              )),
              u && p == h.nodeValue.length)
            )
              for (let m = h, g; m; m = m.parentNode) {
                if ((g = m.nextSibling)) {
                  g.nodeName == 'BR' && (l = a = { node: g.parentNode, offset: Ce(g) + 1 });
                  break;
                }
                let y = m.pmViewDesc;
                if (y && y.node && y.node.isBlock) break;
              }
          } else {
            let m = h.childNodes[p - 1];
            u = m && (m.nodeName == 'BR' || m.contentEditable == 'false');
          }
        }
        if (lt && d.focusNode && d.focusNode != a.node && d.focusNode.nodeType == 1) {
          let h = d.focusNode.childNodes[d.focusOffset];
          h && h.contentEditable == 'false' && (o = !0);
        }
        if (
          !(o || (u && De)) &&
          Zn(l.node, l.offset, d.anchorNode, d.anchorOffset) &&
          Zn(a.node, a.offset, d.focusNode, d.focusOffset)
        )
          return;
        let f = !1;
        if ((c.extend || e == n) && !(u && lt)) {
          c.collapse(l.node, l.offset);
          try {
            (e != n && c.extend(a.node, a.offset), (f = !0));
          } catch {}
        }
        if (!f) {
          if (e > n) {
            let p = l;
            ((l = a), (a = p));
          }
          let h = document.createRange();
          (h.setEnd(a.node, a.offset),
            h.setStart(l.node, l.offset),
            c.removeAllRanges(),
            c.addRange(h));
        }
      }
      ignoreMutation(e) {
        return !this.contentDOM && e.type != 'selection';
      }
      get contentLost() {
        return (
          this.contentDOM && this.contentDOM != this.dom && !this.dom.contains(this.contentDOM)
        );
      }
      markDirty(e, n) {
        for (let r = 0, o = 0; o < this.children.length; o++) {
          let i = this.children[o],
            s = r + i.size;
          if (r == s ? e <= s && n >= r : e < s && n > r) {
            let l = r + i.border,
              a = s - i.border;
            if (e >= l && n <= a) {
              ((this.dirty = e == r || n == s ? Yn : Wp),
                e == l && n == a && (i.contentLost || i.dom.parentNode != this.contentDOM)
                  ? (i.dirty = Mt)
                  : i.markDirty(e - l, n - l));
              return;
            } else
              i.dirty =
                i.dom == i.contentDOM && i.dom.parentNode == this.contentDOM && !i.children.length
                  ? Yn
                  : Mt;
          }
          r = s;
        }
        this.dirty = Yn;
      }
      markParentsDirty() {
        let e = 1;
        for (let n = this.parent; n; n = n.parent, e++) {
          let r = e == 1 ? Yn : Wp;
          n.dirty < r && (n.dirty = r);
        }
      }
      get domAtom() {
        return !1;
      }
      get ignoreForCoords() {
        return !1;
      }
      get ignoreForSelection() {
        return !1;
      }
      isText(e) {
        return !1;
      }
    },
    xs = class extends er {
      constructor(e, n, r, o) {
        let i,
          s = n.type.toDOM;
        if (
          (typeof s == 'function' &&
            (s = s(r, () => {
              if (!i) return o;
              if (i.parent) return i.parent.posBeforeChild(i);
            })),
          !n.type.spec.raw)
        ) {
          if (s.nodeType != 1) {
            let l = document.createElement('span');
            (l.appendChild(s), (s = l));
          }
          ((s.contentEditable = 'false'), s.classList.add('ProseMirror-widget'));
        }
        (super(e, [], s, null), (this.widget = n), (this.widget = n), (i = this));
      }
      matchesWidget(e) {
        return this.dirty == at && e.type.eq(this.widget.type);
      }
      parseRule() {
        return { ignore: !0 };
      }
      stopEvent(e) {
        let n = this.widget.spec.stopEvent;
        return n ? n(e) : !1;
      }
      ignoreMutation(e) {
        return e.type != 'selection' || this.widget.spec.ignoreSelection;
      }
      destroy() {
        (this.widget.type.destroy(this.dom), super.destroy());
      }
      get domAtom() {
        return !0;
      }
      get ignoreForSelection() {
        return !!this.widget.type.spec.relaxedSide;
      }
      get side() {
        return this.widget.type.side;
      }
    },
    sd = class extends er {
      constructor(e, n, r, o) {
        (super(e, [], n, null), (this.textDOM = r), (this.text = o));
      }
      get size() {
        return this.text.length;
      }
      localPosFromDOM(e, n) {
        return e != this.textDOM ? this.posAtStart + (n ? this.size : 0) : this.posAtStart + n;
      }
      domFromPos(e) {
        return { node: this.textDOM, offset: e };
      }
      ignoreMutation(e) {
        return e.type === 'characterData' && e.target.nodeValue == e.oldValue;
      }
    },
    Ur = class t extends er {
      constructor(e, n, r, o, i) {
        (super(e, [], r, o), (this.mark = n), (this.spec = i));
      }
      static create(e, n, r, o) {
        let i = o.nodeViews[n.type.name],
          s = i && i(n, o, r);
        return (
          (!s || !s.dom) && (s = Vt.renderSpec(document, n.type.spec.toDOM(n, r), null, n.attrs)),
          new t(e, n, s.dom, s.contentDOM || s.dom, s)
        );
      }
      parseRule() {
        return this.dirty & Mt || this.mark.type.spec.reparseInView
          ? null
          : { mark: this.mark.type.name, attrs: this.mark.attrs, contentElement: this.contentDOM };
      }
      matchesMark(e) {
        return this.dirty != Mt && this.mark.eq(e);
      }
      markDirty(e, n) {
        if ((super.markDirty(e, n), this.dirty != at)) {
          let r = this.parent;
          for (; !r.node; ) r = r.parent;
          (r.dirty < this.dirty && (r.dirty = this.dirty), (this.dirty = at));
        }
      }
      slice(e, n, r) {
        let o = t.create(this.parent, this.mark, !0, r),
          i = this.children,
          s = this.size;
        (n < s && (i = dd(i, n, s, r)), e > 0 && (i = dd(i, 0, e, r)));
        for (let l = 0; l < i.length; l++) i[l].parent = o;
        return ((o.children = i), o);
      }
      ignoreMutation(e) {
        return this.spec.ignoreMutation ? this.spec.ignoreMutation(e) : super.ignoreMutation(e);
      }
      destroy() {
        (this.spec.destroy && this.spec.destroy(), super.destroy());
      }
    },
    kn = class t extends er {
      constructor(e, n, r, o, i, s, l, a, c) {
        (super(e, [], i, s),
          (this.node = n),
          (this.outerDeco = r),
          (this.innerDeco = o),
          (this.nodeDOM = l));
      }
      static create(e, n, r, o, i, s) {
        let l = i.nodeViews[n.type.name],
          a,
          c =
            l &&
            l(
              n,
              i,
              () => {
                if (!a) return s;
                if (a.parent) return a.parent.posBeforeChild(a);
              },
              r,
              o
            ),
          d = c && c.dom,
          u = c && c.contentDOM;
        if (n.isText) {
          if (!d) d = document.createTextNode(n.text);
          else if (d.nodeType != 3)
            throw new RangeError('Text must be rendered as a DOM text node');
        } else
          d ||
            ({ dom: d, contentDOM: u } = Vt.renderSpec(
              document,
              n.type.spec.toDOM(n),
              null,
              n.attrs
            ));
        !u &&
          !n.isText &&
          d.nodeName != 'BR' &&
          (d.hasAttribute('contenteditable') || (d.contentEditable = 'false'),
          n.type.spec.draggable && (d.draggable = !0));
        let f = d;
        return (
          (d = Em(d, r, n)),
          c
            ? (a = new ld(e, n, r, o, d, u || null, f, c, i, s + 1))
            : n.isText
              ? new ks(e, n, r, o, d, f, i)
              : new t(e, n, r, o, d, u || null, f, i, s + 1)
        );
      }
      parseRule() {
        if (this.node.type.spec.reparseInView) return null;
        let e = { node: this.node.type.name, attrs: this.node.attrs };
        if (
          (this.node.type.whitespace == 'pre' && (e.preserveWhitespace = 'full'), !this.contentDOM)
        )
          e.getContent = () => this.node.content;
        else if (!this.contentLost) e.contentElement = this.contentDOM;
        else {
          for (let n = this.children.length - 1; n >= 0; n--) {
            let r = this.children[n];
            if (this.dom.contains(r.dom.parentNode)) {
              e.contentElement = r.dom.parentNode;
              break;
            }
          }
          e.contentElement || (e.getContent = () => w.empty);
        }
        return e;
      }
      matchesNode(e, n, r) {
        return this.dirty == at && e.eq(this.node) && Cs(n, this.outerDeco) && r.eq(this.innerDeco);
      }
      get size() {
        return this.node.nodeSize;
      }
      get border() {
        return this.node.isLeaf ? 0 : 1;
      }
      updateChildren(e, n) {
        let r = this.node.inlineContent,
          o = n,
          i = e.composing ? this.localCompositionInfo(e, n) : null,
          s = i && i.pos > -1 ? i : null,
          l = i && i.pos < 0,
          a = new cd(this, s && s.node, e);
        (rS(
          this.node,
          this.innerDeco,
          (c, d, u) => {
            (c.spec.marks
              ? a.syncToMarks(c.spec.marks, r, e)
              : c.type.side >= 0 &&
                !u &&
                a.syncToMarks(d == this.node.childCount ? j.none : this.node.child(d).marks, r, e),
              a.placeWidget(c, e, o));
          },
          (c, d, u, f) => {
            a.syncToMarks(c.marks, r, e);
            let h;
            (a.findNodeMatch(c, d, u, f) ||
              (l &&
                e.state.selection.from > o &&
                e.state.selection.to < o + c.nodeSize &&
                (h = a.findIndexWithChild(i.node)) > -1 &&
                a.updateNodeAt(c, d, u, h, e)) ||
              a.updateNextNode(c, d, u, e, f, o) ||
              a.addNode(c, d, u, e, o),
              (o += c.nodeSize));
          }
        ),
          a.syncToMarks([], r, e),
          this.node.isTextblock && a.addTextblockHacks(),
          a.destroyRest(),
          (a.changed || this.dirty == Yn) &&
            (s && this.protectLocalComposition(e, s),
            Tm(this.contentDOM, this.children, e),
            zr && oS(this.dom)));
      }
      localCompositionInfo(e, n) {
        let { from: r, to: o } = e.state.selection;
        if (!(e.state.selection instanceof T) || r < n || o > n + this.node.content.size)
          return null;
        let i = e.input.compositionNode;
        if (!i || !this.dom.contains(i.parentNode)) return null;
        if (this.node.inlineContent) {
          let s = i.nodeValue,
            l = iS(this.node.content, s, r - n, o - n);
          return l < 0 ? null : { node: i, pos: l, text: s };
        } else return { node: i, pos: -1, text: '' };
      }
      protectLocalComposition(e, { node: n, pos: r, text: o }) {
        if (this.getDesc(n)) return;
        let i = n;
        for (; i.parentNode != this.contentDOM; i = i.parentNode) {
          for (; i.previousSibling; ) i.parentNode.removeChild(i.previousSibling);
          for (; i.nextSibling; ) i.parentNode.removeChild(i.nextSibling);
          i.pmViewDesc && (i.pmViewDesc = void 0);
        }
        let s = new sd(this, i, n, o);
        (e.input.compositionNodes.push(s),
          (this.children = dd(this.children, r, r + o.length, e, s)));
      }
      update(e, n, r, o) {
        return this.dirty == Mt || !e.sameMarkup(this.node)
          ? !1
          : (this.updateInner(e, n, r, o), !0);
      }
      updateInner(e, n, r, o) {
        (this.updateOuterDeco(n),
          (this.node = e),
          (this.innerDeco = r),
          this.contentDOM && this.updateChildren(o, this.posAtStart),
          (this.dirty = at));
      }
      updateOuterDeco(e) {
        if (Cs(e, this.outerDeco)) return;
        let n = this.nodeDOM.nodeType != 1,
          r = this.dom;
        ((this.dom = vm(
          this.dom,
          this.nodeDOM,
          ad(this.outerDeco, this.node, n),
          ad(e, this.node, n)
        )),
          this.dom != r && ((r.pmViewDesc = void 0), (this.dom.pmViewDesc = this)),
          (this.outerDeco = e));
      }
      selectNode() {
        this.nodeDOM.nodeType == 1 &&
          (this.nodeDOM.classList.add('ProseMirror-selectednode'),
          (this.contentDOM || !this.node.type.spec.draggable) && (this.nodeDOM.draggable = !0));
      }
      deselectNode() {
        this.nodeDOM.nodeType == 1 &&
          (this.nodeDOM.classList.remove('ProseMirror-selectednode'),
          (this.contentDOM || !this.node.type.spec.draggable) &&
            this.nodeDOM.removeAttribute('draggable'));
      }
      get domAtom() {
        return this.node.isAtom;
      }
    };
  function jp(t, e, n, r, o) {
    Em(r, e, t);
    let i = new kn(void 0, t, e, n, r, r, r, o, 0);
    return (i.contentDOM && i.updateChildren(o, 0), i);
  }
  var ks = class t extends kn {
      constructor(e, n, r, o, i, s, l) {
        super(e, n, r, o, i, null, s, l, 0);
      }
      parseRule() {
        let e = this.nodeDOM.parentNode;
        for (; e && e != this.dom && !e.pmIsDeco; ) e = e.parentNode;
        return { skip: e || !0 };
      }
      update(e, n, r, o) {
        return this.dirty == Mt ||
          (this.dirty != at && !this.inParent()) ||
          !e.sameMarkup(this.node)
          ? !1
          : (this.updateOuterDeco(n),
            (this.dirty != at || e.text != this.node.text) &&
              e.text != this.nodeDOM.nodeValue &&
              ((this.nodeDOM.nodeValue = e.text),
              o.trackWrites == this.nodeDOM && (o.trackWrites = null)),
            (this.node = e),
            (this.dirty = at),
            !0);
      }
      inParent() {
        let e = this.parent.contentDOM;
        for (let n = this.nodeDOM; n; n = n.parentNode) if (n == e) return !0;
        return !1;
      }
      domFromPos(e) {
        return { node: this.nodeDOM, offset: e };
      }
      localPosFromDOM(e, n, r) {
        return e == this.nodeDOM
          ? this.posAtStart + Math.min(n, this.node.text.length)
          : super.localPosFromDOM(e, n, r);
      }
      ignoreMutation(e) {
        return e.type != 'characterData' && e.type != 'selection';
      }
      slice(e, n, r) {
        let o = this.node.cut(e, n),
          i = document.createTextNode(o.text);
        return new t(this.parent, o, this.outerDeco, this.innerDeco, i, i, r);
      }
      markDirty(e, n) {
        (super.markDirty(e, n),
          this.dom != this.nodeDOM &&
            (e == 0 || n == this.nodeDOM.nodeValue.length) &&
            (this.dirty = Mt));
      }
      get domAtom() {
        return !1;
      }
      isText(e) {
        return this.node.text == e;
      }
    },
    Ss = class extends er {
      parseRule() {
        return { ignore: !0 };
      }
      matchesHack(e) {
        return this.dirty == at && this.dom.nodeName == e;
      }
      get domAtom() {
        return !0;
      }
      get ignoreForCoords() {
        return this.dom.nodeName == 'IMG';
      }
    },
    ld = class extends kn {
      constructor(e, n, r, o, i, s, l, a, c, d) {
        (super(e, n, r, o, i, s, l, c, d), (this.spec = a));
      }
      update(e, n, r, o) {
        if (this.dirty == Mt) return !1;
        if (this.spec.update && (this.node.type == e.type || this.spec.multiType)) {
          let i = this.spec.update(e, n, r);
          return (i && this.updateInner(e, n, r, o), i);
        } else return !this.contentDOM && !e.isLeaf ? !1 : super.update(e, n, r, o);
      }
      selectNode() {
        this.spec.selectNode ? this.spec.selectNode() : super.selectNode();
      }
      deselectNode() {
        this.spec.deselectNode ? this.spec.deselectNode() : super.deselectNode();
      }
      setSelection(e, n, r, o) {
        this.spec.setSelection
          ? this.spec.setSelection(e, n, r.root)
          : super.setSelection(e, n, r, o);
      }
      destroy() {
        (this.spec.destroy && this.spec.destroy(), super.destroy());
      }
      stopEvent(e) {
        return this.spec.stopEvent ? this.spec.stopEvent(e) : !1;
      }
      ignoreMutation(e) {
        return this.spec.ignoreMutation ? this.spec.ignoreMutation(e) : super.ignoreMutation(e);
      }
    };
  function Tm(t, e, n) {
    let r = t.firstChild,
      o = !1;
    for (let i = 0; i < e.length; i++) {
      let s = e[i],
        l = s.dom;
      if (l.parentNode == t) {
        for (; l != r; ) ((r = Kp(r)), (o = !0));
        r = r.nextSibling;
      } else ((o = !0), t.insertBefore(l, r));
      if (s instanceof Ur) {
        let a = r ? r.previousSibling : t.lastChild;
        (Tm(s.contentDOM, s.children, n), (r = a ? a.nextSibling : t.firstChild));
      }
    }
    for (; r; ) ((r = Kp(r)), (o = !0));
    o && n.trackWrites == t && (n.trackWrites = null);
  }
  var Uo = function (t) {
    t && (this.nodeName = t);
  };
  Uo.prototype = Object.create(null);
  var Jn = [new Uo()];
  function ad(t, e, n) {
    if (t.length == 0) return Jn;
    let r = n ? Jn[0] : new Uo(),
      o = [r];
    for (let i = 0; i < t.length; i++) {
      let s = t[i].type.attrs;
      if (s) {
        s.nodeName && o.push((r = new Uo(s.nodeName)));
        for (let l in s) {
          let a = s[l];
          a != null &&
            (n && o.length == 1 && o.push((r = new Uo(e.isInline ? 'span' : 'div'))),
            l == 'class'
              ? (r.class = (r.class ? r.class + ' ' : '') + a)
              : l == 'style'
                ? (r.style = (r.style ? r.style + ';' : '') + a)
                : l != 'nodeName' && (r[l] = a));
        }
      }
    }
    return o;
  }
  function vm(t, e, n, r) {
    if (n == Jn && r == Jn) return e;
    let o = e;
    for (let i = 0; i < r.length; i++) {
      let s = r[i],
        l = n[i];
      if (i) {
        let a;
        ((l &&
          l.nodeName == s.nodeName &&
          o != t &&
          (a = o.parentNode) &&
          a.nodeName.toLowerCase() == s.nodeName) ||
          ((a = document.createElement(s.nodeName)),
          (a.pmIsDeco = !0),
          a.appendChild(o),
          (l = Jn[0])),
          (o = a));
      }
      eS(o, l || Jn[0], s);
    }
    return o;
  }
  function eS(t, e, n) {
    for (let r in e)
      r != 'class' && r != 'style' && r != 'nodeName' && !(r in n) && t.removeAttribute(r);
    for (let r in n)
      r != 'class' && r != 'style' && r != 'nodeName' && n[r] != e[r] && t.setAttribute(r, n[r]);
    if (e.class != n.class) {
      let r = e.class ? e.class.split(' ').filter(Boolean) : [],
        o = n.class ? n.class.split(' ').filter(Boolean) : [];
      for (let i = 0; i < r.length; i++) o.indexOf(r[i]) == -1 && t.classList.remove(r[i]);
      for (let i = 0; i < o.length; i++) r.indexOf(o[i]) == -1 && t.classList.add(o[i]);
      t.classList.length == 0 && t.removeAttribute('class');
    }
    if (e.style != n.style) {
      if (e.style) {
        let r = /\s*([\w\-\xa1-\uffff]+)\s*:(?:"(?:\\.|[^"])*"|'(?:\\.|[^'])*'|\(.*?\)|[^;])*/g,
          o;
        for (; (o = r.exec(e.style)); ) t.style.removeProperty(o[1]);
      }
      n.style && (t.style.cssText += n.style);
    }
  }
  function Em(t, e, n) {
    return vm(t, t, Jn, ad(e, n, t.nodeType != 1));
  }
  function Cs(t, e) {
    if (t.length != e.length) return !1;
    for (let n = 0; n < t.length; n++) if (!t[n].type.eq(e[n].type)) return !1;
    return !0;
  }
  function Kp(t) {
    let e = t.nextSibling;
    return (t.parentNode.removeChild(t), e);
  }
  var cd = class {
    constructor(e, n, r) {
      ((this.lock = n),
        (this.view = r),
        (this.index = 0),
        (this.stack = []),
        (this.changed = !1),
        (this.top = e),
        (this.preMatch = tS(e.node.content, e)));
    }
    destroyBetween(e, n) {
      if (e != n) {
        for (let r = e; r < n; r++) this.top.children[r].destroy();
        (this.top.children.splice(e, n - e), (this.changed = !0));
      }
    }
    destroyRest() {
      this.destroyBetween(this.index, this.top.children.length);
    }
    syncToMarks(e, n, r) {
      let o = 0,
        i = this.stack.length >> 1,
        s = Math.min(i, e.length);
      for (
        ;
        o < s &&
        (o == i - 1 ? this.top : this.stack[(o + 1) << 1]).matchesMark(e[o]) &&
        e[o].type.spec.spanning !== !1;
      )
        o++;
      for (; o < i; )
        (this.destroyRest(),
          (this.top.dirty = at),
          (this.index = this.stack.pop()),
          (this.top = this.stack.pop()),
          i--);
      for (; i < e.length; ) {
        this.stack.push(this.top, this.index + 1);
        let l = -1;
        for (let a = this.index; a < Math.min(this.index + 3, this.top.children.length); a++) {
          let c = this.top.children[a];
          if (c.matchesMark(e[i]) && !this.isLocked(c.dom)) {
            l = a;
            break;
          }
        }
        if (l > -1)
          (l > this.index && ((this.changed = !0), this.destroyBetween(this.index, l)),
            (this.top = this.top.children[this.index]));
        else {
          let a = Ur.create(this.top, e[i], n, r);
          (this.top.children.splice(this.index, 0, a), (this.top = a), (this.changed = !0));
        }
        ((this.index = 0), i++);
      }
    }
    findNodeMatch(e, n, r, o) {
      let i = -1,
        s;
      if (
        o >= this.preMatch.index &&
        (s = this.preMatch.matches[o - this.preMatch.index]).parent == this.top &&
        s.matchesNode(e, n, r)
      )
        i = this.top.children.indexOf(s, this.index);
      else
        for (let l = this.index, a = Math.min(this.top.children.length, l + 5); l < a; l++) {
          let c = this.top.children[l];
          if (c.matchesNode(e, n, r) && !this.preMatch.matched.has(c)) {
            i = l;
            break;
          }
        }
      return i < 0 ? !1 : (this.destroyBetween(this.index, i), this.index++, !0);
    }
    updateNodeAt(e, n, r, o, i) {
      let s = this.top.children[o];
      return (
        s.dirty == Mt && s.dom == s.contentDOM && (s.dirty = Yn),
        s.update(e, n, r, i) ? (this.destroyBetween(this.index, o), this.index++, !0) : !1
      );
    }
    findIndexWithChild(e) {
      for (;;) {
        let n = e.parentNode;
        if (!n) return -1;
        if (n == this.top.contentDOM) {
          let r = e.pmViewDesc;
          if (r) {
            for (let o = this.index; o < this.top.children.length; o++)
              if (this.top.children[o] == r) return o;
          }
          return -1;
        }
        e = n;
      }
    }
    updateNextNode(e, n, r, o, i, s) {
      for (let l = this.index; l < this.top.children.length; l++) {
        let a = this.top.children[l];
        if (a instanceof kn) {
          let c = this.preMatch.matched.get(a);
          if (c != null && c != i) return !1;
          let d = a.dom,
            u,
            f =
              this.isLocked(d) &&
              !(
                e.isText &&
                a.node &&
                a.node.isText &&
                a.nodeDOM.nodeValue == e.text &&
                a.dirty != Mt &&
                Cs(n, a.outerDeco)
              );
          if (!f && a.update(e, n, r, o))
            return (
              this.destroyBetween(this.index, l),
              a.dom != d && (this.changed = !0),
              this.index++,
              !0
            );
          if (!f && (u = this.recreateWrapper(a, e, n, r, o, s)))
            return (
              this.destroyBetween(this.index, l),
              (this.top.children[this.index] = u),
              u.contentDOM && ((u.dirty = Yn), u.updateChildren(o, s + 1), (u.dirty = at)),
              (this.changed = !0),
              this.index++,
              !0
            );
          break;
        }
      }
      return !1;
    }
    recreateWrapper(e, n, r, o, i, s) {
      if (
        e.dirty ||
        n.isAtom ||
        !e.children.length ||
        !e.node.content.eq(n.content) ||
        !Cs(r, e.outerDeco) ||
        !o.eq(e.innerDeco)
      )
        return null;
      let l = kn.create(this.top, n, r, o, i, s);
      if (l.contentDOM) {
        ((l.children = e.children), (e.children = []));
        for (let a of l.children) a.parent = l;
      }
      return (e.destroy(), l);
    }
    addNode(e, n, r, o, i) {
      let s = kn.create(this.top, e, n, r, o, i);
      (s.contentDOM && s.updateChildren(o, i + 1),
        this.top.children.splice(this.index++, 0, s),
        (this.changed = !0));
    }
    placeWidget(e, n, r) {
      let o = this.index < this.top.children.length ? this.top.children[this.index] : null;
      if (o && o.matchesWidget(e) && (e == o.widget || !o.widget.type.toDOM.parentNode))
        this.index++;
      else {
        let i = new xs(this.top, e, n, r);
        (this.top.children.splice(this.index++, 0, i), (this.changed = !0));
      }
    }
    addTextblockHacks() {
      let e = this.top.children[this.index - 1],
        n = this.top;
      for (; e instanceof Ur; ) ((n = e), (e = n.children[n.children.length - 1]));
      (!e ||
        !(e instanceof ks) ||
        /\n$/.test(e.node.text) ||
        (this.view.requiresGeckoHackNode && /\s$/.test(e.node.text))) &&
        ((De || we) && e && e.dom.contentEditable == 'false' && this.addHackNode('IMG', n),
        this.addHackNode('BR', this.top));
    }
    addHackNode(e, n) {
      if (n == this.top && this.index < n.children.length && n.children[this.index].matchesHack(e))
        this.index++;
      else {
        let r = document.createElement(e);
        (e == 'IMG' && ((r.className = 'ProseMirror-separator'), (r.alt = '')),
          e == 'BR' && (r.className = 'ProseMirror-trailingBreak'));
        let o = new Ss(this.top, [], r, null);
        (n != this.top ? n.children.push(o) : n.children.splice(this.index++, 0, o),
          (this.changed = !0));
      }
    }
    isLocked(e) {
      return this.lock && (e == this.lock || (e.nodeType == 1 && e.contains(this.lock.parentNode)));
    }
  };
  function tS(t, e) {
    let n = e,
      r = n.children.length,
      o = t.childCount,
      i = new Map(),
      s = [];
    e: for (; o > 0; ) {
      let l;
      for (;;)
        if (r) {
          let c = n.children[r - 1];
          if (c instanceof Ur) ((n = c), (r = c.children.length));
          else {
            ((l = c), r--);
            break;
          }
        } else {
          if (n == e) break e;
          ((r = n.parent.children.indexOf(n)), (n = n.parent));
        }
      let a = l.node;
      if (a) {
        if (a != t.child(o - 1)) break;
        (--o, i.set(l, o), s.push(l));
      }
    }
    return { index: o, matched: i, matches: s.reverse() };
  }
  function nS(t, e) {
    return t.type.side - e.type.side;
  }
  function rS(t, e, n, r) {
    let o = e.locals(t),
      i = 0;
    if (o.length == 0) {
      for (let c = 0; c < t.childCount; c++) {
        let d = t.child(c);
        (r(d, o, e.forChild(i, d), c), (i += d.nodeSize));
      }
      return;
    }
    let s = 0,
      l = [],
      a = null;
    for (let c = 0; ; ) {
      let d, u;
      for (; s < o.length && o[s].to == i; ) {
        let g = o[s++];
        g.widget && (d ? (u || (u = [d])).push(g) : (d = g));
      }
      if (d)
        if (u) {
          u.sort(nS);
          for (let g = 0; g < u.length; g++) n(u[g], c, !!a);
        } else n(d, c, !!a);
      let f, h;
      if (a) ((h = -1), (f = a), (a = null));
      else if (c < t.childCount) ((h = c), (f = t.child(c++)));
      else break;
      for (let g = 0; g < l.length; g++) l[g].to <= i && l.splice(g--, 1);
      for (; s < o.length && o[s].from <= i && o[s].to > i; ) l.push(o[s++]);
      let p = i + f.nodeSize;
      if (f.isText) {
        let g = p;
        s < o.length && o[s].from < g && (g = o[s].from);
        for (let y = 0; y < l.length; y++) l[y].to < g && (g = l[y].to);
        g < p && ((a = f.cut(g - i)), (f = f.cut(0, g - i)), (p = g), (h = -1));
      } else for (; s < o.length && o[s].to < p; ) s++;
      let m = f.isInline && !f.isLeaf ? l.filter((g) => !g.inline) : l.slice();
      (r(f, m, e.forChild(i, f), h), (i = p));
    }
  }
  function oS(t) {
    if (t.nodeName == 'UL' || t.nodeName == 'OL') {
      let e = t.style.cssText;
      ((t.style.cssText = e + '; list-style: square !important'),
        window.getComputedStyle(t).listStyle,
        (t.style.cssText = e));
    }
  }
  function iS(t, e, n, r) {
    for (let o = 0, i = 0; o < t.childCount && i <= r; ) {
      let s = t.child(o++),
        l = i;
      if (((i += s.nodeSize), !s.isText)) continue;
      let a = s.text;
      for (; o < t.childCount; ) {
        let c = t.child(o++);
        if (((i += c.nodeSize), !c.isText)) break;
        a += c.text;
      }
      if (i >= n) {
        if (i >= r && a.slice(r - e.length - l, r - l) == e) return r - e.length;
        let c = l < r ? a.lastIndexOf(e, r - l - 1) : -1;
        if (c >= 0 && c + e.length + l >= n) return l + c;
        if (n == r && a.length >= r + e.length - l && a.slice(r - l, r - l + e.length) == e)
          return r;
      }
    }
    return -1;
  }
  function dd(t, e, n, r, o) {
    let i = [];
    for (let s = 0, l = 0; s < t.length; s++) {
      let a = t[s],
        c = l,
        d = (l += a.size);
      c >= n || d <= e
        ? i.push(a)
        : (c < e && i.push(a.slice(0, e - c, r)),
          o && (i.push(o), (o = void 0)),
          d > n && i.push(a.slice(n - c, a.size, r)));
    }
    return i;
  }
  function kd(t, e = null) {
    let n = t.domSelectionRange(),
      r = t.state.doc;
    if (!n.focusNode) return null;
    let o = t.docView.nearestDesc(n.focusNode),
      i = o && o.size == 0,
      s = t.docView.posFromDOM(n.focusNode, n.focusOffset, 1);
    if (s < 0) return null;
    let l = r.resolve(s),
      a,
      c;
    if (Is(n)) {
      for (a = s; o && !o.node; ) o = o.parent;
      let u = o.node;
      if (
        o &&
        u.isAtom &&
        N.isSelectable(u) &&
        o.parent &&
        !(u.isInline && Pk(n.focusNode, n.focusOffset, o.dom))
      ) {
        let f = o.posBefore;
        c = new N(s == f ? l : r.resolve(f));
      }
    } else {
      if (n instanceof t.dom.ownerDocument.defaultView.Selection && n.rangeCount > 1) {
        let u = s,
          f = s;
        for (let h = 0; h < n.rangeCount; h++) {
          let p = n.getRangeAt(h);
          ((u = Math.min(u, t.docView.posFromDOM(p.startContainer, p.startOffset, 1))),
            (f = Math.max(f, t.docView.posFromDOM(p.endContainer, p.endOffset, -1))));
        }
        if (u < 0) return null;
        (([a, s] = f == t.state.selection.anchor ? [f, u] : [u, f]), (l = r.resolve(s)));
      } else a = t.docView.posFromDOM(n.anchorNode, n.anchorOffset, 1);
      if (a < 0) return null;
    }
    let d = r.resolve(a);
    if (!c) {
      let u = e == 'pointer' || (t.state.selection.head < l.pos && !i) ? 1 : -1;
      c = Sd(t, d, l, u);
    }
    return c;
  }
  function Am(t) {
    return t.editable
      ? t.hasFocus()
      : Im(t) && document.activeElement && document.activeElement.contains(t.dom);
  }
  function Gt(t, e = !1) {
    let n = t.state.selection;
    if ((Nm(t, n), !!Am(t))) {
      if (!e && t.input.mouseDown && t.input.mouseDown.allowDefault && we) {
        let r = t.domSelectionRange(),
          o = t.domObserver.currentSelection;
        if (
          r.anchorNode &&
          o.anchorNode &&
          Zn(r.anchorNode, r.anchorOffset, o.anchorNode, o.anchorOffset)
        ) {
          ((t.input.mouseDown.delayedSelectionSync = !0), t.domObserver.setCurSelection());
          return;
        }
      }
      if ((t.domObserver.disconnectSelection(), t.cursorWrapper)) lS(t);
      else {
        let { anchor: r, head: o } = n,
          i,
          s;
        (qp &&
          !(n instanceof T) &&
          (n.$from.parent.inlineContent || (i = Yp(t, n.from)),
          !n.empty && !n.$from.parent.inlineContent && (s = Yp(t, n.to))),
          t.docView.setSelection(r, o, t, e),
          qp && (i && Jp(i), s && Jp(s)),
          n.visible
            ? t.dom.classList.remove('ProseMirror-hideselection')
            : (t.dom.classList.add('ProseMirror-hideselection'),
              'onselectionchange' in document && sS(t)));
      }
      (t.domObserver.setCurSelection(), t.domObserver.connectSelection());
    }
  }
  var qp = De || (we && ym < 63);
  function Yp(t, e) {
    let { node: n, offset: r } = t.docView.domFromPos(e, 0),
      o = r < n.childNodes.length ? n.childNodes[r] : null,
      i = r ? n.childNodes[r - 1] : null;
    if (De && o && o.contentEditable == 'false') return Qc(o);
    if ((!o || o.contentEditable == 'false') && (!i || i.contentEditable == 'false')) {
      if (o) return Qc(o);
      if (i) return Qc(i);
    }
  }
  function Qc(t) {
    return (
      (t.contentEditable = 'true'),
      De && t.draggable && ((t.draggable = !1), (t.wasDraggable = !0)),
      t
    );
  }
  function Jp(t) {
    ((t.contentEditable = 'false'),
      t.wasDraggable && ((t.draggable = !0), (t.wasDraggable = null)));
  }
  function sS(t) {
    let e = t.dom.ownerDocument;
    e.removeEventListener('selectionchange', t.input.hideSelectionGuard);
    let n = t.domSelectionRange(),
      r = n.anchorNode,
      o = n.anchorOffset;
    e.addEventListener(
      'selectionchange',
      (t.input.hideSelectionGuard = () => {
        (n.anchorNode != r || n.anchorOffset != o) &&
          (e.removeEventListener('selectionchange', t.input.hideSelectionGuard),
          setTimeout(() => {
            (!Am(t) || t.state.selection.visible) &&
              t.dom.classList.remove('ProseMirror-hideselection');
          }, 20));
      })
    );
  }
  function lS(t) {
    let e = t.domSelection();
    if (!e) return;
    let n = t.cursorWrapper.dom,
      r = n.nodeName == 'IMG';
    (r ? e.collapse(n.parentNode, Ce(n) + 1) : e.collapse(n, 0),
      !r && !t.state.selection.visible && Ke && xn <= 11 && ((n.disabled = !0), (n.disabled = !1)));
  }
  function Nm(t, e) {
    if (e instanceof N) {
      let n = t.docView.descAt(e.from);
      n != t.lastSelectedViewDesc && (Gp(t), n && n.selectNode(), (t.lastSelectedViewDesc = n));
    } else Gp(t);
  }
  function Gp(t) {
    t.lastSelectedViewDesc &&
      (t.lastSelectedViewDesc.parent && t.lastSelectedViewDesc.deselectNode(),
      (t.lastSelectedViewDesc = void 0));
  }
  function Sd(t, e, n, r) {
    return t.someProp('createSelectionBetween', (o) => o(t, e, n)) || T.between(e, n, r);
  }
  function Xp(t) {
    return t.editable && !t.hasFocus() ? !1 : Im(t);
  }
  function Im(t) {
    let e = t.domSelectionRange();
    if (!e.anchorNode) return !1;
    try {
      return (
        t.dom.contains(e.anchorNode.nodeType == 3 ? e.anchorNode.parentNode : e.anchorNode) &&
        (t.editable ||
          t.dom.contains(e.focusNode.nodeType == 3 ? e.focusNode.parentNode : e.focusNode))
      );
    } catch {
      return !1;
    }
  }
  function aS(t) {
    let e = t.docView.domFromPos(t.state.selection.anchor, 0),
      n = t.domSelectionRange();
    return Zn(e.node, e.offset, n.anchorNode, n.anchorOffset);
  }
  function ud(t, e) {
    let { $anchor: n, $head: r } = t.selection,
      o = e > 0 ? n.max(r) : n.min(r),
      i = o.parent.inlineContent
        ? o.depth
          ? t.doc.resolve(e > 0 ? o.after() : o.before())
          : null
        : o;
    return i && D.findFrom(i, e);
  }
  function bn(t, e) {
    return (t.dispatch(t.state.tr.setSelection(e).scrollIntoView()), !0);
  }
  function Qp(t, e, n) {
    let r = t.state.selection;
    if (r instanceof T)
      if (n.indexOf('s') > -1) {
        let { $head: o } = r,
          i = o.textOffset ? null : e < 0 ? o.nodeBefore : o.nodeAfter;
        if (!i || i.isText || !i.isLeaf) return !1;
        let s = t.state.doc.resolve(o.pos + i.nodeSize * (e < 0 ? -1 : 1));
        return bn(t, new T(r.$anchor, s));
      } else if (r.empty) {
        if (t.endOfTextblock(e > 0 ? 'forward' : 'backward')) {
          let o = ud(t.state, e);
          return o && o instanceof N ? bn(t, o) : !1;
        } else if (!(it && n.indexOf('m') > -1)) {
          let o = r.$head,
            i = o.textOffset ? null : e < 0 ? o.nodeBefore : o.nodeAfter,
            s;
          if (!i || i.isText) return !1;
          let l = e < 0 ? o.pos - i.nodeSize : o.pos;
          return i.isAtom || ((s = t.docView.descAt(l)) && !s.contentDOM)
            ? N.isSelectable(i)
              ? bn(t, new N(e < 0 ? t.state.doc.resolve(o.pos - i.nodeSize) : o))
              : qo
                ? bn(t, new T(t.state.doc.resolve(e < 0 ? l : l + i.nodeSize)))
                : !1
            : !1;
        }
      } else return !1;
    else {
      if (r instanceof N && r.node.isInline) return bn(t, new T(e > 0 ? r.$to : r.$from));
      {
        let o = ud(t.state, e);
        return o ? bn(t, o) : !1;
      }
    }
  }
  function Ms(t) {
    return t.nodeType == 3 ? t.nodeValue.length : t.childNodes.length;
  }
  function Ho(t, e) {
    let n = t.pmViewDesc;
    return n && n.size == 0 && (e < 0 || t.nextSibling || t.nodeName != 'BR');
  }
  function Pr(t, e) {
    return e < 0 ? cS(t) : dS(t);
  }
  function cS(t) {
    let e = t.domSelectionRange(),
      n = e.focusNode,
      r = e.focusOffset;
    if (!n) return;
    let o,
      i,
      s = !1;
    for (lt && n.nodeType == 1 && r < Ms(n) && Ho(n.childNodes[r], -1) && (s = !0); ; )
      if (r > 0) {
        if (n.nodeType != 1) break;
        {
          let l = n.childNodes[r - 1];
          if (Ho(l, -1)) ((o = n), (i = --r));
          else if (l.nodeType == 3) ((n = l), (r = n.nodeValue.length));
          else break;
        }
      } else {
        if (Om(n)) break;
        {
          let l = n.previousSibling;
          for (; l && Ho(l, -1); ) ((o = n.parentNode), (i = Ce(l)), (l = l.previousSibling));
          if (l) ((n = l), (r = Ms(n)));
          else {
            if (((n = n.parentNode), n == t.dom)) break;
            r = 0;
          }
        }
      }
    s ? fd(t, n, r) : o && fd(t, o, i);
  }
  function dS(t) {
    let e = t.domSelectionRange(),
      n = e.focusNode,
      r = e.focusOffset;
    if (!n) return;
    let o = Ms(n),
      i,
      s;
    for (;;)
      if (r < o) {
        if (n.nodeType != 1) break;
        let l = n.childNodes[r];
        if (Ho(l, 1)) ((i = n), (s = ++r));
        else break;
      } else {
        if (Om(n)) break;
        {
          let l = n.nextSibling;
          for (; l && Ho(l, 1); ) ((i = l.parentNode), (s = Ce(l) + 1), (l = l.nextSibling));
          if (l) ((n = l), (r = 0), (o = Ms(n)));
          else {
            if (((n = n.parentNode), n == t.dom)) break;
            r = o = 0;
          }
        }
      }
    i && fd(t, i, s);
  }
  function Om(t) {
    let e = t.pmViewDesc;
    return e && e.node && e.node.isBlock;
  }
  function uS(t, e) {
    for (; t && e == t.childNodes.length && !Ko(t); ) ((e = Ce(t) + 1), (t = t.parentNode));
    for (; t && e < t.childNodes.length; ) {
      let n = t.childNodes[e];
      if (n.nodeType == 3) return n;
      if (n.nodeType == 1 && n.contentEditable == 'false') break;
      ((t = n), (e = 0));
    }
  }
  function fS(t, e) {
    for (; t && !e && !Ko(t); ) ((e = Ce(t)), (t = t.parentNode));
    for (; t && e; ) {
      let n = t.childNodes[e - 1];
      if (n.nodeType == 3) return n;
      if (n.nodeType == 1 && n.contentEditable == 'false') break;
      ((t = n), (e = t.childNodes.length));
    }
  }
  function fd(t, e, n) {
    if (e.nodeType != 3) {
      let i, s;
      (s = uS(e, n)) ? ((e = s), (n = 0)) : (i = fS(e, n)) && ((e = i), (n = i.nodeValue.length));
    }
    let r = t.domSelection();
    if (!r) return;
    if (Is(r)) {
      let i = document.createRange();
      (i.setEnd(e, n), i.setStart(e, n), r.removeAllRanges(), r.addRange(i));
    } else r.extend && r.extend(e, n);
    t.domObserver.setCurSelection();
    let { state: o } = t;
    setTimeout(() => {
      t.state == o && Gt(t);
    }, 50);
  }
  function Zp(t, e) {
    let n = t.state.doc.resolve(e);
    if (!(we || bm) && n.parent.inlineContent) {
      let o = t.coordsAtPos(e);
      if (e > n.start()) {
        let i = t.coordsAtPos(e - 1),
          s = (i.top + i.bottom) / 2;
        if (s > o.top && s < o.bottom && Math.abs(i.left - o.left) > 1)
          return i.left < o.left ? 'ltr' : 'rtl';
      }
      if (e < n.end()) {
        let i = t.coordsAtPos(e + 1),
          s = (i.top + i.bottom) / 2;
        if (s > o.top && s < o.bottom && Math.abs(i.left - o.left) > 1)
          return i.left > o.left ? 'ltr' : 'rtl';
      }
    }
    return getComputedStyle(t.dom).direction == 'rtl' ? 'rtl' : 'ltr';
  }
  function em(t, e, n) {
    let r = t.state.selection;
    if ((r instanceof T && !r.empty) || n.indexOf('s') > -1 || (it && n.indexOf('m') > -1))
      return !1;
    let { $from: o, $to: i } = r;
    if (!o.parent.inlineContent || t.endOfTextblock(e < 0 ? 'up' : 'down')) {
      let s = ud(t.state, e);
      if (s && s instanceof N) return bn(t, s);
    }
    if (!o.parent.inlineContent) {
      let s = e < 0 ? o : i,
        l = r instanceof Se ? D.near(s, e) : D.findFrom(s, e);
      return l ? bn(t, l) : !1;
    }
    return !1;
  }
  function tm(t, e) {
    if (!(t.state.selection instanceof T)) return !0;
    let { $head: n, $anchor: r, empty: o } = t.state.selection;
    if (!n.sameParent(r)) return !0;
    if (!o) return !1;
    if (t.endOfTextblock(e > 0 ? 'forward' : 'backward')) return !0;
    let i = !n.textOffset && (e < 0 ? n.nodeBefore : n.nodeAfter);
    if (i && !i.isText) {
      let s = t.state.tr;
      return (
        e < 0 ? s.delete(n.pos - i.nodeSize, n.pos) : s.delete(n.pos, n.pos + i.nodeSize),
        t.dispatch(s),
        !0
      );
    }
    return !1;
  }
  function nm(t, e, n) {
    (t.domObserver.stop(), (e.contentEditable = n), t.domObserver.start());
  }
  function hS(t) {
    if (!De || t.state.selection.$head.parentOffset > 0) return !1;
    let { focusNode: e, focusOffset: n } = t.domSelectionRange();
    if (e && e.nodeType == 1 && n == 0 && e.firstChild && e.firstChild.contentEditable == 'false') {
      let r = e.firstChild;
      (nm(t, r, 'true'), setTimeout(() => nm(t, r, 'false'), 20));
    }
    return !1;
  }
  function pS(t) {
    let e = '';
    return (
      t.ctrlKey && (e += 'c'),
      t.metaKey && (e += 'm'),
      t.altKey && (e += 'a'),
      t.shiftKey && (e += 's'),
      e
    );
  }
  function mS(t, e) {
    let n = e.keyCode,
      r = pS(e);
    if (n == 8 || (it && n == 72 && r == 'c')) return tm(t, -1) || Pr(t, -1);
    if ((n == 46 && !e.shiftKey) || (it && n == 68 && r == 'c')) return tm(t, 1) || Pr(t, 1);
    if (n == 13 || n == 27) return !0;
    if (n == 37 || (it && n == 66 && r == 'c')) {
      let o = n == 37 ? (Zp(t, t.state.selection.from) == 'ltr' ? -1 : 1) : -1;
      return Qp(t, o, r) || Pr(t, o);
    } else if (n == 39 || (it && n == 70 && r == 'c')) {
      let o = n == 39 ? (Zp(t, t.state.selection.from) == 'ltr' ? 1 : -1) : 1;
      return Qp(t, o, r) || Pr(t, o);
    } else {
      if (n == 38 || (it && n == 80 && r == 'c')) return em(t, -1, r) || Pr(t, -1);
      if (n == 40 || (it && n == 78 && r == 'c')) return hS(t) || em(t, 1, r) || Pr(t, 1);
      if (r == (it ? 'm' : 'c') && (n == 66 || n == 73 || n == 89 || n == 90)) return !0;
    }
    return !1;
  }
  function Cd(t, e) {
    t.someProp('transformCopied', (h) => {
      e = h(e, t);
    });
    let n = [],
      { content: r, openStart: o, openEnd: i } = e;
    for (; o > 1 && i > 1 && r.childCount == 1 && r.firstChild.childCount == 1; ) {
      (o--, i--);
      let h = r.firstChild;
      (n.push(h.type.name, h.attrs != h.type.defaultAttrs ? h.attrs : null), (r = h.content));
    }
    let s = t.someProp('clipboardSerializer') || Vt.fromSchema(t.state.schema),
      l = Bm(),
      a = l.createElement('div');
    a.appendChild(s.serializeFragment(r, { document: l }));
    let c = a.firstChild,
      d,
      u = 0;
    for (; c && c.nodeType == 1 && (d = _m[c.nodeName.toLowerCase()]); ) {
      for (let h = d.length - 1; h >= 0; h--) {
        let p = l.createElement(d[h]);
        for (; a.firstChild; ) p.appendChild(a.firstChild);
        (a.appendChild(p), u++);
      }
      c = a.firstChild;
    }
    c &&
      c.nodeType == 1 &&
      c.setAttribute('data-pm-slice', `${o} ${i}${u ? ` -${u}` : ''} ${JSON.stringify(n)}`);
    let f =
      t.someProp('clipboardTextSerializer', (h) => h(e, t)) ||
      e.content.textBetween(
        0,
        e.content.size,
        `

`
      );
    return { dom: a, text: f, slice: e };
  }
  function Dm(t, e, n, r, o) {
    let i = o.parent.type.spec.code,
      s,
      l;
    if (!n && !e) return null;
    let a = !!e && (r || i || !n);
    if (a) {
      if (
        (t.someProp('transformPastedText', (f) => {
          e = f(e, i || r, t);
        }),
        i)
      )
        return (
          (l = new C(
            w.from(
              t.state.schema.text(
                e.replace(
                  /\r\n?/g,
                  `
`
                )
              )
            ),
            0,
            0
          )),
          t.someProp('transformPasted', (f) => {
            l = f(l, t, !0);
          }),
          l
        );
      let u = t.someProp('clipboardTextParser', (f) => f(e, o, r, t));
      if (u) l = u;
      else {
        let f = o.marks(),
          { schema: h } = t.state,
          p = Vt.fromSchema(h);
        ((s = document.createElement('div')),
          e.split(/(?:\r\n?|\n)+/).forEach((m) => {
            let g = s.appendChild(document.createElement('p'));
            m && g.appendChild(p.serializeNode(h.text(m, f)));
          }));
      }
    } else
      (t.someProp('transformPastedHTML', (u) => {
        n = u(n, t);
      }),
        (s = wS(n)),
        qo && xS(s));
    let c = s && s.querySelector('[data-pm-slice]'),
      d = c && /^(\d+) (\d+)(?: -(\d+))? (.*)/.exec(c.getAttribute('data-pm-slice') || '');
    if (d && d[3])
      for (let u = +d[3]; u > 0; u--) {
        let f = s.firstChild;
        for (; f && f.nodeType != 1; ) f = f.nextSibling;
        if (!f) break;
        s = f;
      }
    if (
      (l ||
        (l = (
          t.someProp('clipboardParser') ||
          t.someProp('domParser') ||
          St.fromSchema(t.state.schema)
        ).parseSlice(s, {
          preserveWhitespace: !!(a || d),
          context: o,
          ruleFromNode(f) {
            return f.nodeName == 'BR' &&
              !f.nextSibling &&
              f.parentNode &&
              !gS.test(f.parentNode.nodeName)
              ? { ignore: !0 }
              : null;
          },
        })),
      d)
    )
      l = kS(rm(l, +d[1], +d[2]), d[4]);
    else if (((l = C.maxOpen(yS(l.content, o), !0)), l.openStart || l.openEnd)) {
      let u = 0,
        f = 0;
      for (
        let h = l.content.firstChild;
        u < l.openStart && !h.type.spec.isolating;
        u++, h = h.firstChild
      );
      for (
        let h = l.content.lastChild;
        f < l.openEnd && !h.type.spec.isolating;
        f++, h = h.lastChild
      );
      l = rm(l, u, f);
    }
    return (
      t.someProp('transformPasted', (u) => {
        l = u(l, t, a);
      }),
      l
    );
  }
  var gS =
    /^(a|abbr|acronym|b|cite|code|del|em|i|ins|kbd|label|output|q|ruby|s|samp|span|strong|sub|sup|time|u|tt|var)$/i;
  function yS(t, e) {
    if (t.childCount < 2) return t;
    for (let n = e.depth; n >= 0; n--) {
      let o = e.node(n).contentMatchAt(e.index(n)),
        i,
        s = [];
      if (
        (t.forEach((l) => {
          if (!s) return;
          let a = o.findWrapping(l.type),
            c;
          if (!a) return (s = null);
          if ((c = s.length && i.length && Lm(a, i, l, s[s.length - 1], 0))) s[s.length - 1] = c;
          else {
            s.length && (s[s.length - 1] = Pm(s[s.length - 1], i.length));
            let d = Rm(l, a);
            (s.push(d), (o = o.matchType(d.type)), (i = a));
          }
        }),
        s)
      )
        return w.from(s);
    }
    return t;
  }
  function Rm(t, e, n = 0) {
    for (let r = e.length - 1; r >= n; r--) t = e[r].create(null, w.from(t));
    return t;
  }
  function Lm(t, e, n, r, o) {
    if (o < t.length && o < e.length && t[o] == e[o]) {
      let i = Lm(t, e, n, r.lastChild, o + 1);
      if (i) return r.copy(r.content.replaceChild(r.childCount - 1, i));
      if (r.contentMatchAt(r.childCount).matchType(o == t.length - 1 ? n.type : t[o + 1]))
        return r.copy(r.content.append(w.from(Rm(n, t, o + 1))));
    }
  }
  function Pm(t, e) {
    if (e == 0) return t;
    let n = t.content.replaceChild(t.childCount - 1, Pm(t.lastChild, e - 1)),
      r = t.contentMatchAt(t.childCount).fillBefore(w.empty, !0);
    return t.copy(n.append(r));
  }
  function hd(t, e, n, r, o, i) {
    let s = e < 0 ? t.firstChild : t.lastChild,
      l = s.content;
    return (
      t.childCount > 1 && (i = 0),
      o < r - 1 && (l = hd(l, e, n, r, o + 1, i)),
      o >= n &&
        (l =
          e < 0
            ? s
                .contentMatchAt(0)
                .fillBefore(l, i <= o)
                .append(l)
            : l.append(s.contentMatchAt(s.childCount).fillBefore(w.empty, !0))),
      t.replaceChild(e < 0 ? 0 : t.childCount - 1, s.copy(l))
    );
  }
  function rm(t, e, n) {
    return (
      e < t.openStart && (t = new C(hd(t.content, -1, e, t.openStart, 0, t.openEnd), e, t.openEnd)),
      n < t.openEnd && (t = new C(hd(t.content, 1, n, t.openEnd, 0, 0), t.openStart, n)),
      t
    );
  }
  var _m = {
      thead: ['table'],
      tbody: ['table'],
      tfoot: ['table'],
      caption: ['table'],
      colgroup: ['table'],
      col: ['table', 'colgroup'],
      tr: ['table', 'tbody'],
      td: ['table', 'tbody', 'tr'],
      th: ['table', 'tbody', 'tr'],
    },
    om = null;
  function Bm() {
    return om || (om = document.implementation.createHTMLDocument('title'));
  }
  var Zc = null;
  function bS(t) {
    let e = window.trustedTypes;
    return e
      ? (Zc ||
          (Zc =
            e.defaultPolicy || e.createPolicy('ProseMirrorClipboard', { createHTML: (n) => n })),
        Zc.createHTML(t))
      : t;
  }
  function wS(t) {
    let e = /^(\s*<meta [^>]*>)*/.exec(t);
    e && (t = t.slice(e[0].length));
    let n = Bm().createElement('div'),
      r = /<([a-z][^>\s]+)/i.exec(t),
      o;
    if (
      ((o = r && _m[r[1].toLowerCase()]) &&
        (t =
          o.map((i) => '<' + i + '>').join('') +
          t +
          o
            .map((i) => '</' + i + '>')
            .reverse()
            .join('')),
      (n.innerHTML = bS(t)),
      o)
    )
      for (let i = 0; i < o.length; i++) n = n.querySelector(o[i]) || n;
    return n;
  }
  function xS(t) {
    let e = t.querySelectorAll(
      we ? 'span:not([class]):not([style])' : 'span.Apple-converted-space'
    );
    for (let n = 0; n < e.length; n++) {
      let r = e[n];
      r.childNodes.length == 1 &&
        r.textContent == '\xA0' &&
        r.parentNode &&
        r.parentNode.replaceChild(t.ownerDocument.createTextNode(' '), r);
    }
  }
  function kS(t, e) {
    if (!t.size) return t;
    let n = t.content.firstChild.type.schema,
      r;
    try {
      r = JSON.parse(e);
    } catch {
      return t;
    }
    let { content: o, openStart: i, openEnd: s } = t;
    for (let l = r.length - 2; l >= 0; l -= 2) {
      let a = n.nodes[r[l]];
      if (!a || a.hasRequiredAttrs()) break;
      ((o = w.from(a.create(r[l + 1], o))), i++, s++);
    }
    return new C(o, i, s);
  }
  var ze = {},
    Ue = {},
    SS = { touchstart: !0, touchmove: !0 },
    pd = class {
      constructor() {
        ((this.shiftKey = !1),
          (this.mouseDown = null),
          (this.lastKeyCode = null),
          (this.lastKeyCodeTime = 0),
          (this.lastClick = { time: 0, x: 0, y: 0, type: '', button: 0 }),
          (this.lastSelectionOrigin = null),
          (this.lastSelectionTime = 0),
          (this.lastIOSEnter = 0),
          (this.lastIOSEnterFallbackTimeout = -1),
          (this.lastFocus = 0),
          (this.lastTouch = 0),
          (this.lastChromeDelete = 0),
          (this.composing = !1),
          (this.compositionNode = null),
          (this.composingTimeout = -1),
          (this.compositionNodes = []),
          (this.compositionEndedAt = -2e8),
          (this.compositionID = 1),
          (this.compositionPendingChanges = 0),
          (this.domChangeCount = 0),
          (this.eventHandlers = Object.create(null)),
          (this.hideSelectionGuard = null));
      }
    };
  function CS(t) {
    for (let e in ze) {
      let n = ze[e];
      t.dom.addEventListener(
        e,
        (t.input.eventHandlers[e] = (r) => {
          TS(t, r) && !Md(t, r) && (t.editable || !(r.type in Ue)) && n(t, r);
        }),
        SS[e] ? { passive: !0 } : void 0
      );
    }
    (De && t.dom.addEventListener('input', () => null), md(t));
  }
  function wn(t, e) {
    ((t.input.lastSelectionOrigin = e), (t.input.lastSelectionTime = Date.now()));
  }
  function MS(t) {
    t.domObserver.stop();
    for (let e in t.input.eventHandlers) t.dom.removeEventListener(e, t.input.eventHandlers[e]);
    (clearTimeout(t.input.composingTimeout), clearTimeout(t.input.lastIOSEnterFallbackTimeout));
  }
  function md(t) {
    t.someProp('handleDOMEvents', (e) => {
      for (let n in e)
        t.input.eventHandlers[n] ||
          t.dom.addEventListener(n, (t.input.eventHandlers[n] = (r) => Md(t, r)));
    });
  }
  function Md(t, e) {
    return t.someProp('handleDOMEvents', (n) => {
      let r = n[e.type];
      return r ? r(t, e) || e.defaultPrevented : !1;
    });
  }
  function TS(t, e) {
    if (!e.bubbles) return !0;
    if (e.defaultPrevented) return !1;
    for (let n = e.target; n != t.dom; n = n.parentNode)
      if (!n || n.nodeType == 11 || (n.pmViewDesc && n.pmViewDesc.stopEvent(e))) return !1;
    return !0;
  }
  function vS(t, e) {
    !Md(t, e) && ze[e.type] && (t.editable || !(e.type in Ue)) && ze[e.type](t, e);
  }
  Ue.keydown = (t, e) => {
    let n = e;
    if (
      ((t.input.shiftKey = n.keyCode == 16 || n.shiftKey),
      !zm(t, n) &&
        ((t.input.lastKeyCode = n.keyCode),
        (t.input.lastKeyCodeTime = Date.now()),
        !(Jt && we && n.keyCode == 13)))
    )
      if (
        (n.keyCode != 229 && t.domObserver.forceFlush(),
        zr && n.keyCode == 13 && !n.ctrlKey && !n.altKey && !n.metaKey)
      ) {
        let r = Date.now();
        ((t.input.lastIOSEnter = r),
          (t.input.lastIOSEnterFallbackTimeout = setTimeout(() => {
            t.input.lastIOSEnter == r &&
              (t.someProp('handleKeyDown', (o) => o(t, qn(13, 'Enter'))),
              (t.input.lastIOSEnter = 0));
          }, 200)));
      } else
        t.someProp('handleKeyDown', (r) => r(t, n)) || mS(t, n) ? n.preventDefault() : wn(t, 'key');
  };
  Ue.keyup = (t, e) => {
    e.keyCode == 16 && (t.input.shiftKey = !1);
  };
  Ue.keypress = (t, e) => {
    let n = e;
    if (zm(t, n) || !n.charCode || (n.ctrlKey && !n.altKey) || (it && n.metaKey)) return;
    if (t.someProp('handleKeyPress', (o) => o(t, n))) {
      n.preventDefault();
      return;
    }
    let r = t.state.selection;
    if (!(r instanceof T) || !r.$from.sameParent(r.$to)) {
      let o = String.fromCharCode(n.charCode),
        i = () => t.state.tr.insertText(o).scrollIntoView();
      (!/[\r\n]/.test(o) &&
        !t.someProp('handleTextInput', (s) => s(t, r.$from.pos, r.$to.pos, o, i)) &&
        t.dispatch(i()),
        n.preventDefault());
    }
  };
  function Os(t) {
    return { left: t.clientX, top: t.clientY };
  }
  function ES(t, e) {
    let n = e.x - t.clientX,
      r = e.y - t.clientY;
    return n * n + r * r < 100;
  }
  function Td(t, e, n, r, o) {
    if (r == -1) return !1;
    let i = t.state.doc.resolve(r);
    for (let s = i.depth + 1; s > 0; s--)
      if (
        t.someProp(e, (l) =>
          s > i.depth
            ? l(t, n, i.nodeAfter, i.before(s), o, !0)
            : l(t, n, i.node(s), i.before(s), o, !1)
        )
      )
        return !0;
    return !1;
  }
  function Br(t, e, n) {
    if ((t.focused || t.focus(), t.state.selection.eq(e))) return;
    let r = t.state.tr.setSelection(e);
    (n == 'pointer' && r.setMeta('pointer', !0), t.dispatch(r));
  }
  function AS(t, e) {
    if (e == -1) return !1;
    let n = t.state.doc.resolve(e),
      r = n.nodeAfter;
    return r && r.isAtom && N.isSelectable(r) ? (Br(t, new N(n), 'pointer'), !0) : !1;
  }
  function NS(t, e) {
    if (e == -1) return !1;
    let n = t.state.selection,
      r,
      o;
    n instanceof N && (r = n.node);
    let i = t.state.doc.resolve(e);
    for (let s = i.depth + 1; s > 0; s--) {
      let l = s > i.depth ? i.nodeAfter : i.node(s);
      if (N.isSelectable(l)) {
        r && n.$from.depth > 0 && s >= n.$from.depth && i.before(n.$from.depth + 1) == n.$from.pos
          ? (o = i.before(n.$from.depth))
          : (o = i.before(s));
        break;
      }
    }
    return o != null ? (Br(t, N.create(t.state.doc, o), 'pointer'), !0) : !1;
  }
  function IS(t, e, n, r, o) {
    return (
      Td(t, 'handleClickOn', e, n, r) ||
      t.someProp('handleClick', (i) => i(t, e, r)) ||
      (o ? NS(t, n) : AS(t, n))
    );
  }
  function OS(t, e, n, r) {
    return (
      Td(t, 'handleDoubleClickOn', e, n, r) || t.someProp('handleDoubleClick', (o) => o(t, e, r))
    );
  }
  function DS(t, e, n, r) {
    return (
      Td(t, 'handleTripleClickOn', e, n, r) ||
      t.someProp('handleTripleClick', (o) => o(t, e, r)) ||
      RS(t, n, r)
    );
  }
  function RS(t, e, n) {
    if (n.button != 0) return !1;
    let r = t.state.doc;
    if (e == -1)
      return r.inlineContent ? (Br(t, T.create(r, 0, r.content.size), 'pointer'), !0) : !1;
    let o = r.resolve(e);
    for (let i = o.depth + 1; i > 0; i--) {
      let s = i > o.depth ? o.nodeAfter : o.node(i),
        l = o.before(i);
      if (s.inlineContent) Br(t, T.create(r, l + 1, l + 1 + s.content.size), 'pointer');
      else if (N.isSelectable(s)) Br(t, N.create(r, l), 'pointer');
      else continue;
      return !0;
    }
  }
  function vd(t) {
    return Ts(t);
  }
  var $m = it ? 'metaKey' : 'ctrlKey';
  ze.mousedown = (t, e) => {
    let n = e;
    t.input.shiftKey = n.shiftKey;
    let r = vd(t),
      o = Date.now(),
      i = 'singleClick';
    (o - t.input.lastClick.time < 500 &&
      ES(n, t.input.lastClick) &&
      !n[$m] &&
      t.input.lastClick.button == n.button &&
      (t.input.lastClick.type == 'singleClick'
        ? (i = 'doubleClick')
        : t.input.lastClick.type == 'doubleClick' && (i = 'tripleClick')),
      (t.input.lastClick = { time: o, x: n.clientX, y: n.clientY, type: i, button: n.button }));
    let s = t.posAtCoords(Os(n));
    s &&
      (i == 'singleClick'
        ? (t.input.mouseDown && t.input.mouseDown.done(),
          (t.input.mouseDown = new gd(t, s, n, !!r)))
        : (i == 'doubleClick' ? OS : DS)(t, s.pos, s.inside, n)
          ? n.preventDefault()
          : wn(t, 'pointer'));
  };
  var gd = class {
    constructor(e, n, r, o) {
      ((this.view = e),
        (this.pos = n),
        (this.event = r),
        (this.flushed = o),
        (this.delayedSelectionSync = !1),
        (this.mightDrag = null),
        (this.startDoc = e.state.doc),
        (this.selectNode = !!r[$m]),
        (this.allowDefault = r.shiftKey));
      let i, s;
      if (n.inside > -1) ((i = e.state.doc.nodeAt(n.inside)), (s = n.inside));
      else {
        let d = e.state.doc.resolve(n.pos);
        ((i = d.parent), (s = d.depth ? d.before() : 0));
      }
      let l = o ? null : r.target,
        a = l ? e.docView.nearestDesc(l, !0) : null;
      this.target = a && a.nodeDOM.nodeType == 1 ? a.nodeDOM : null;
      let { selection: c } = e.state;
      (((r.button == 0 && i.type.spec.draggable && i.type.spec.selectable !== !1) ||
        (c instanceof N && c.from <= s && c.to > s)) &&
        (this.mightDrag = {
          node: i,
          pos: s,
          addAttr: !!(this.target && !this.target.draggable),
          setUneditable: !!(this.target && lt && !this.target.hasAttribute('contentEditable')),
        }),
        this.target &&
          this.mightDrag &&
          (this.mightDrag.addAttr || this.mightDrag.setUneditable) &&
          (this.view.domObserver.stop(),
          this.mightDrag.addAttr && (this.target.draggable = !0),
          this.mightDrag.setUneditable &&
            setTimeout(() => {
              this.view.input.mouseDown == this &&
                this.target.setAttribute('contentEditable', 'false');
            }, 20),
          this.view.domObserver.start()),
        e.root.addEventListener('mouseup', (this.up = this.up.bind(this))),
        e.root.addEventListener('mousemove', (this.move = this.move.bind(this))),
        wn(e, 'pointer'));
    }
    done() {
      (this.view.root.removeEventListener('mouseup', this.up),
        this.view.root.removeEventListener('mousemove', this.move),
        this.mightDrag &&
          this.target &&
          (this.view.domObserver.stop(),
          this.mightDrag.addAttr && this.target.removeAttribute('draggable'),
          this.mightDrag.setUneditable && this.target.removeAttribute('contentEditable'),
          this.view.domObserver.start()),
        this.delayedSelectionSync && setTimeout(() => Gt(this.view)),
        (this.view.input.mouseDown = null));
    }
    up(e) {
      if ((this.done(), !this.view.dom.contains(e.target))) return;
      let n = this.pos;
      (this.view.state.doc != this.startDoc && (n = this.view.posAtCoords(Os(e))),
        this.updateAllowDefault(e),
        this.allowDefault || !n
          ? wn(this.view, 'pointer')
          : IS(this.view, n.pos, n.inside, e, this.selectNode)
            ? e.preventDefault()
            : e.button == 0 &&
                (this.flushed ||
                  (De && this.mightDrag && !this.mightDrag.node.isAtom) ||
                  (we &&
                    !this.view.state.selection.visible &&
                    Math.min(
                      Math.abs(n.pos - this.view.state.selection.from),
                      Math.abs(n.pos - this.view.state.selection.to)
                    ) <= 2))
              ? (Br(this.view, D.near(this.view.state.doc.resolve(n.pos)), 'pointer'),
                e.preventDefault())
              : wn(this.view, 'pointer'));
    }
    move(e) {
      (this.updateAllowDefault(e), wn(this.view, 'pointer'), e.buttons == 0 && this.done());
    }
    updateAllowDefault(e) {
      !this.allowDefault &&
        (Math.abs(this.event.x - e.clientX) > 4 || Math.abs(this.event.y - e.clientY) > 4) &&
        (this.allowDefault = !0);
    }
  };
  ze.touchstart = (t) => {
    ((t.input.lastTouch = Date.now()), vd(t), wn(t, 'pointer'));
  };
  ze.touchmove = (t) => {
    ((t.input.lastTouch = Date.now()), wn(t, 'pointer'));
  };
  ze.contextmenu = (t) => vd(t);
  function zm(t, e) {
    return t.composing
      ? !0
      : De && Math.abs(e.timeStamp - t.input.compositionEndedAt) < 500
        ? ((t.input.compositionEndedAt = -2e8), !0)
        : !1;
  }
  var LS = Jt ? 5e3 : -1;
  Ue.compositionstart = Ue.compositionupdate = (t) => {
    if (!t.composing) {
      t.domObserver.flush();
      let { state: e } = t,
        n = e.selection.$to;
      if (
        e.selection instanceof T &&
        (e.storedMarks ||
          (!n.textOffset &&
            n.parentOffset &&
            n.nodeBefore.marks.some((r) => r.type.spec.inclusive === !1)) ||
          (we && bm && PS(t)))
      )
        ((t.markCursor = t.state.storedMarks || n.marks()), Ts(t, !0), (t.markCursor = null));
      else if (
        (Ts(t, !e.selection.empty),
        lt && e.selection.empty && n.parentOffset && !n.textOffset && n.nodeBefore.marks.length)
      ) {
        let r = t.domSelectionRange();
        for (let o = r.focusNode, i = r.focusOffset; o && o.nodeType == 1 && i != 0; ) {
          let s = i < 0 ? o.lastChild : o.childNodes[i - 1];
          if (!s) break;
          if (s.nodeType == 3) {
            let l = t.domSelection();
            l && l.collapse(s, s.nodeValue.length);
            break;
          } else ((o = s), (i = -1));
        }
      }
      t.input.composing = !0;
    }
    Um(t, LS);
  };
  function PS(t) {
    let { focusNode: e, focusOffset: n } = t.domSelectionRange();
    if (!e || e.nodeType != 1 || n >= e.childNodes.length) return !1;
    let r = e.childNodes[n];
    return r.nodeType == 1 && r.contentEditable == 'false';
  }
  Ue.compositionend = (t, e) => {
    t.composing &&
      ((t.input.composing = !1),
      (t.input.compositionEndedAt = e.timeStamp),
      (t.input.compositionPendingChanges = t.domObserver.pendingRecords().length
        ? t.input.compositionID
        : 0),
      (t.input.compositionNode = null),
      t.input.compositionPendingChanges && Promise.resolve().then(() => t.domObserver.flush()),
      t.input.compositionID++,
      Um(t, 20));
  };
  function Um(t, e) {
    (clearTimeout(t.input.composingTimeout),
      e > -1 && (t.input.composingTimeout = setTimeout(() => Ts(t), e)));
  }
  function Hm(t) {
    for (
      t.composing && ((t.input.composing = !1), (t.input.compositionEndedAt = BS()));
      t.input.compositionNodes.length > 0;
    )
      t.input.compositionNodes.pop().markParentsDirty();
  }
  function _S(t) {
    let e = t.domSelectionRange();
    if (!e.focusNode) return null;
    let n = Rk(e.focusNode, e.focusOffset),
      r = Lk(e.focusNode, e.focusOffset);
    if (n && r && n != r) {
      let o = r.pmViewDesc,
        i = t.domObserver.lastChangedTextNode;
      if (n == i || r == i) return i;
      if (!o || !o.isText(r.nodeValue)) return r;
      if (t.input.compositionNode == r) {
        let s = n.pmViewDesc;
        if (!(!s || !s.isText(n.nodeValue))) return r;
      }
    }
    return n || r;
  }
  function BS() {
    let t = document.createEvent('Event');
    return (t.initEvent('event', !0, !0), t.timeStamp);
  }
  function Ts(t, e = !1) {
    if (!(Jt && t.domObserver.flushingSoon >= 0)) {
      if ((t.domObserver.forceFlush(), Hm(t), e || (t.docView && t.docView.dirty))) {
        let n = kd(t),
          r = t.state.selection;
        return (
          n && !n.eq(r)
            ? t.dispatch(t.state.tr.setSelection(n))
            : (t.markCursor || e) && !r.$from.node(r.$from.sharedDepth(r.to)).inlineContent
              ? t.dispatch(t.state.tr.deleteSelection())
              : t.updateState(t.state),
          !0
        );
      }
      return !1;
    }
  }
  function $S(t, e) {
    if (!t.dom.parentNode) return;
    let n = t.dom.parentNode.appendChild(document.createElement('div'));
    (n.appendChild(e), (n.style.cssText = 'position: fixed; left: -10000px; top: 10px'));
    let r = getSelection(),
      o = document.createRange();
    (o.selectNodeContents(e),
      t.dom.blur(),
      r.removeAllRanges(),
      r.addRange(o),
      setTimeout(() => {
        (n.parentNode && n.parentNode.removeChild(n), t.focus());
      }, 50));
  }
  var Fo = (Ke && xn < 15) || (zr && $k < 604);
  ze.copy = Ue.cut = (t, e) => {
    let n = e,
      r = t.state.selection,
      o = n.type == 'cut';
    if (r.empty) return;
    let i = Fo ? null : n.clipboardData,
      s = r.content(),
      { dom: l, text: a } = Cd(t, s);
    (i
      ? (n.preventDefault(),
        i.clearData(),
        i.setData('text/html', l.innerHTML),
        i.setData('text/plain', a))
      : $S(t, l),
      o && t.dispatch(t.state.tr.deleteSelection().scrollIntoView().setMeta('uiEvent', 'cut')));
  };
  function zS(t) {
    return t.openStart == 0 && t.openEnd == 0 && t.content.childCount == 1
      ? t.content.firstChild
      : null;
  }
  function US(t, e) {
    if (!t.dom.parentNode) return;
    let n = t.input.shiftKey || t.state.selection.$from.parent.type.spec.code,
      r = t.dom.parentNode.appendChild(document.createElement(n ? 'textarea' : 'div'));
    (n || (r.contentEditable = 'true'),
      (r.style.cssText = 'position: fixed; left: -10000px; top: 10px'),
      r.focus());
    let o = t.input.shiftKey && t.input.lastKeyCode != 45;
    setTimeout(() => {
      (t.focus(),
        r.parentNode && r.parentNode.removeChild(r),
        n ? Vo(t, r.value, null, o, e) : Vo(t, r.textContent, r.innerHTML, o, e));
    }, 50);
  }
  function Vo(t, e, n, r, o) {
    let i = Dm(t, e, n, r, t.state.selection.$from);
    if (t.someProp('handlePaste', (a) => a(t, o, i || C.empty))) return !0;
    if (!i) return !1;
    let s = zS(i),
      l = s ? t.state.tr.replaceSelectionWith(s, r) : t.state.tr.replaceSelection(i);
    return (t.dispatch(l.scrollIntoView().setMeta('paste', !0).setMeta('uiEvent', 'paste')), !0);
  }
  function Fm(t) {
    let e = t.getData('text/plain') || t.getData('Text');
    if (e) return e;
    let n = t.getData('text/uri-list');
    return n ? n.replace(/\r?\n/g, ' ') : '';
  }
  Ue.paste = (t, e) => {
    let n = e;
    if (t.composing && !Jt) return;
    let r = Fo ? null : n.clipboardData,
      o = t.input.shiftKey && t.input.lastKeyCode != 45;
    r && Vo(t, Fm(r), r.getData('text/html'), o, n) ? n.preventDefault() : US(t, n);
  };
  var vs = class {
      constructor(e, n, r) {
        ((this.slice = e), (this.move = n), (this.node = r));
      }
    },
    HS = it ? 'altKey' : 'ctrlKey';
  function Vm(t, e) {
    let n = t.someProp('dragCopies', (r) => !r(e));
    return n ?? !e[HS];
  }
  ze.dragstart = (t, e) => {
    let n = e,
      r = t.input.mouseDown;
    if ((r && r.done(), !n.dataTransfer)) return;
    let o = t.state.selection,
      i = o.empty ? null : t.posAtCoords(Os(n)),
      s;
    if (!(i && i.pos >= o.from && i.pos <= (o instanceof N ? o.to - 1 : o.to))) {
      if (r && r.mightDrag) s = N.create(t.state.doc, r.mightDrag.pos);
      else if (n.target && n.target.nodeType == 1) {
        let u = t.docView.nearestDesc(n.target, !0);
        u &&
          u.node.type.spec.draggable &&
          u != t.docView &&
          (s = N.create(t.state.doc, u.posBefore));
      }
    }
    let l = (s || t.state.selection).content(),
      { dom: a, text: c, slice: d } = Cd(t, l);
    ((!n.dataTransfer.files.length || !we || ym > 120) && n.dataTransfer.clearData(),
      n.dataTransfer.setData(Fo ? 'Text' : 'text/html', a.innerHTML),
      (n.dataTransfer.effectAllowed = 'copyMove'),
      Fo || n.dataTransfer.setData('text/plain', c),
      (t.dragging = new vs(d, Vm(t, n), s)));
  };
  ze.dragend = (t) => {
    let e = t.dragging;
    window.setTimeout(() => {
      t.dragging == e && (t.dragging = null);
    }, 50);
  };
  Ue.dragover = Ue.dragenter = (t, e) => e.preventDefault();
  Ue.drop = (t, e) => {
    try {
      FS(t, e, t.dragging);
    } finally {
      t.dragging = null;
    }
  };
  function FS(t, e, n) {
    if (!e.dataTransfer) return;
    let r = t.posAtCoords(Os(e));
    if (!r) return;
    let o = t.state.doc.resolve(r.pos),
      i = n && n.slice;
    i
      ? t.someProp('transformPasted', (h) => {
          i = h(i, t, !1);
        })
      : (i = Dm(t, Fm(e.dataTransfer), Fo ? null : e.dataTransfer.getData('text/html'), !1, o));
    let s = !!(n && Vm(t, e));
    if (t.someProp('handleDrop', (h) => h(t, e, i || C.empty, s))) {
      e.preventDefault();
      return;
    }
    if (!i) return;
    e.preventDefault();
    let l = i ? ms(t.state.doc, o.pos, i) : o.pos;
    l == null && (l = o.pos);
    let a = t.state.tr;
    if (s) {
      let { node: h } = n;
      h ? h.replace(a) : a.deleteSelection();
    }
    let c = a.mapping.map(l),
      d = i.openStart == 0 && i.openEnd == 0 && i.content.childCount == 1,
      u = a.doc;
    if ((d ? a.replaceRangeWith(c, c, i.content.firstChild) : a.replaceRange(c, c, i), a.doc.eq(u)))
      return;
    let f = a.doc.resolve(c);
    if (
      d &&
      N.isSelectable(i.content.firstChild) &&
      f.nodeAfter &&
      f.nodeAfter.sameMarkup(i.content.firstChild)
    )
      a.setSelection(new N(f));
    else {
      let h = a.mapping.map(l);
      (a.mapping.maps[a.mapping.maps.length - 1].forEach((p, m, g, y) => (h = y)),
        a.setSelection(Sd(t, f, a.doc.resolve(h))));
    }
    (t.focus(), t.dispatch(a.setMeta('uiEvent', 'drop')));
  }
  ze.focus = (t) => {
    ((t.input.lastFocus = Date.now()),
      t.focused ||
        (t.domObserver.stop(),
        t.dom.classList.add('ProseMirror-focused'),
        t.domObserver.start(),
        (t.focused = !0),
        setTimeout(() => {
          t.docView &&
            t.hasFocus() &&
            !t.domObserver.currentSelection.eq(t.domSelectionRange()) &&
            Gt(t);
        }, 20)));
  };
  ze.blur = (t, e) => {
    let n = e;
    t.focused &&
      (t.domObserver.stop(),
      t.dom.classList.remove('ProseMirror-focused'),
      t.domObserver.start(),
      n.relatedTarget && t.dom.contains(n.relatedTarget) && t.domObserver.currentSelection.clear(),
      (t.focused = !1));
  };
  ze.beforeinput = (t, e) => {
    if (we && Jt && e.inputType == 'deleteContentBackward') {
      t.domObserver.flushSoon();
      let { domChangeCount: r } = t.input;
      setTimeout(() => {
        if (
          t.input.domChangeCount != r ||
          (t.dom.blur(), t.focus(), t.someProp('handleKeyDown', (i) => i(t, qn(8, 'Backspace'))))
        )
          return;
        let { $cursor: o } = t.state.selection;
        o && o.pos > 0 && t.dispatch(t.state.tr.delete(o.pos - 1, o.pos).scrollIntoView());
      }, 50);
    }
  };
  for (let t in Ue) ze[t] = Ue[t];
  function Wo(t, e) {
    if (t == e) return !0;
    for (let n in t) if (t[n] !== e[n]) return !1;
    for (let n in e) if (!(n in t)) return !1;
    return !0;
  }
  var Es = class t {
      constructor(e, n) {
        ((this.toDOM = e), (this.spec = n || Xn), (this.side = this.spec.side || 0));
      }
      map(e, n, r, o) {
        let { pos: i, deleted: s } = e.mapResult(n.from + o, this.side < 0 ? -1 : 1);
        return s ? null : new K(i - r, i - r, this);
      }
      valid() {
        return !0;
      }
      eq(e) {
        return (
          this == e ||
          (e instanceof t &&
            ((this.spec.key && this.spec.key == e.spec.key) ||
              (this.toDOM == e.toDOM && Wo(this.spec, e.spec))))
        );
      }
      destroy(e) {
        this.spec.destroy && this.spec.destroy(e);
      }
    },
    Gn = class t {
      constructor(e, n) {
        ((this.attrs = e), (this.spec = n || Xn));
      }
      map(e, n, r, o) {
        let i = e.map(n.from + o, this.spec.inclusiveStart ? -1 : 1) - r,
          s = e.map(n.to + o, this.spec.inclusiveEnd ? 1 : -1) - r;
        return i >= s ? null : new K(i, s, this);
      }
      valid(e, n) {
        return n.from < n.to;
      }
      eq(e) {
        return this == e || (e instanceof t && Wo(this.attrs, e.attrs) && Wo(this.spec, e.spec));
      }
      static is(e) {
        return e.type instanceof t;
      }
      destroy() {}
    },
    yd = class t {
      constructor(e, n) {
        ((this.attrs = e), (this.spec = n || Xn));
      }
      map(e, n, r, o) {
        let i = e.mapResult(n.from + o, 1);
        if (i.deleted) return null;
        let s = e.mapResult(n.to + o, -1);
        return s.deleted || s.pos <= i.pos ? null : new K(i.pos - r, s.pos - r, this);
      }
      valid(e, n) {
        let { index: r, offset: o } = e.content.findIndex(n.from),
          i;
        return o == n.from && !(i = e.child(r)).isText && o + i.nodeSize == n.to;
      }
      eq(e) {
        return this == e || (e instanceof t && Wo(this.attrs, e.attrs) && Wo(this.spec, e.spec));
      }
      destroy() {}
    },
    K = class t {
      constructor(e, n, r) {
        ((this.from = e), (this.to = n), (this.type = r));
      }
      copy(e, n) {
        return new t(e, n, this.type);
      }
      eq(e, n = 0) {
        return this.type.eq(e.type) && this.from + n == e.from && this.to + n == e.to;
      }
      map(e, n, r) {
        return this.type.map(e, this, n, r);
      }
      static widget(e, n, r) {
        return new t(e, e, new Es(n, r));
      }
      static inline(e, n, r, o) {
        return new t(e, n, new Gn(r, o));
      }
      static node(e, n, r, o) {
        return new t(e, n, new yd(r, o));
      }
      get spec() {
        return this.type.spec;
      }
      get inline() {
        return this.type instanceof Gn;
      }
      get widget() {
        return this.type instanceof Es;
      }
    },
    _r = [],
    Xn = {},
    W = class t {
      constructor(e, n) {
        ((this.local = e.length ? e : _r), (this.children = n.length ? n : _r));
      }
      static create(e, n) {
        return n.length ? Ns(n, e, 0, Xn) : Oe;
      }
      find(e, n, r) {
        let o = [];
        return (this.findInner(e ?? 0, n ?? 1e9, o, 0, r), o);
      }
      findInner(e, n, r, o, i) {
        for (let s = 0; s < this.local.length; s++) {
          let l = this.local[s];
          l.from <= n && l.to >= e && (!i || i(l.spec)) && r.push(l.copy(l.from + o, l.to + o));
        }
        for (let s = 0; s < this.children.length; s += 3)
          if (this.children[s] < n && this.children[s + 1] > e) {
            let l = this.children[s] + 1;
            this.children[s + 2].findInner(e - l, n - l, r, o + l, i);
          }
      }
      map(e, n, r) {
        return this == Oe || e.maps.length == 0 ? this : this.mapInner(e, n, 0, 0, r || Xn);
      }
      mapInner(e, n, r, o, i) {
        let s;
        for (let l = 0; l < this.local.length; l++) {
          let a = this.local[l].map(e, r, o);
          a && a.type.valid(n, a)
            ? (s || (s = [])).push(a)
            : i.onRemove && i.onRemove(this.local[l].spec);
        }
        return this.children.length
          ? VS(this.children, s || [], e, n, r, o, i)
          : s
            ? new t(s.sort(Qn), _r)
            : Oe;
      }
      add(e, n) {
        return n.length ? (this == Oe ? t.create(e, n) : this.addInner(e, n, 0)) : this;
      }
      addInner(e, n, r) {
        let o,
          i = 0;
        e.forEach((l, a) => {
          let c = a + r,
            d;
          if ((d = jm(n, l, c))) {
            for (o || (o = this.children.slice()); i < o.length && o[i] < a; ) i += 3;
            (o[i] == a
              ? (o[i + 2] = o[i + 2].addInner(l, d, c + 1))
              : o.splice(i, 0, a, a + l.nodeSize, Ns(d, l, c + 1, Xn)),
              (i += 3));
          }
        });
        let s = Wm(i ? Km(n) : n, -r);
        for (let l = 0; l < s.length; l++) s[l].type.valid(e, s[l]) || s.splice(l--, 1);
        return new t(s.length ? this.local.concat(s).sort(Qn) : this.local, o || this.children);
      }
      remove(e) {
        return e.length == 0 || this == Oe ? this : this.removeInner(e, 0);
      }
      removeInner(e, n) {
        let r = this.children,
          o = this.local;
        for (let i = 0; i < r.length; i += 3) {
          let s,
            l = r[i] + n,
            a = r[i + 1] + n;
          for (let d = 0, u; d < e.length; d++)
            (u = e[d]) && u.from > l && u.to < a && ((e[d] = null), (s || (s = [])).push(u));
          if (!s) continue;
          r == this.children && (r = this.children.slice());
          let c = r[i + 2].removeInner(s, l + 1);
          c != Oe ? (r[i + 2] = c) : (r.splice(i, 3), (i -= 3));
        }
        if (o.length) {
          for (let i = 0, s; i < e.length; i++)
            if ((s = e[i]))
              for (let l = 0; l < o.length; l++)
                o[l].eq(s, n) && (o == this.local && (o = this.local.slice()), o.splice(l--, 1));
        }
        return r == this.children && o == this.local
          ? this
          : o.length || r.length
            ? new t(o, r)
            : Oe;
      }
      forChild(e, n) {
        if (this == Oe) return this;
        if (n.isLeaf) return t.empty;
        let r, o;
        for (let l = 0; l < this.children.length; l += 3)
          if (this.children[l] >= e) {
            this.children[l] == e && (r = this.children[l + 2]);
            break;
          }
        let i = e + 1,
          s = i + n.content.size;
        for (let l = 0; l < this.local.length; l++) {
          let a = this.local[l];
          if (a.from < s && a.to > i && a.type instanceof Gn) {
            let c = Math.max(i, a.from) - i,
              d = Math.min(s, a.to) - i;
            c < d && (o || (o = [])).push(a.copy(c, d));
          }
        }
        if (o) {
          let l = new t(o.sort(Qn), _r);
          return r ? new As([l, r]) : l;
        }
        return r || Oe;
      }
      eq(e) {
        if (this == e) return !0;
        if (
          !(e instanceof t) ||
          this.local.length != e.local.length ||
          this.children.length != e.children.length
        )
          return !1;
        for (let n = 0; n < this.local.length; n++) if (!this.local[n].eq(e.local[n])) return !1;
        for (let n = 0; n < this.children.length; n += 3)
          if (
            this.children[n] != e.children[n] ||
            this.children[n + 1] != e.children[n + 1] ||
            !this.children[n + 2].eq(e.children[n + 2])
          )
            return !1;
        return !0;
      }
      locals(e) {
        return Ed(this.localsInner(e));
      }
      localsInner(e) {
        if (this == Oe) return _r;
        if (e.inlineContent || !this.local.some(Gn.is)) return this.local;
        let n = [];
        for (let r = 0; r < this.local.length; r++)
          this.local[r].type instanceof Gn || n.push(this.local[r]);
        return n;
      }
      forEachSet(e) {
        e(this);
      }
    };
  W.empty = new W([], []);
  W.removeOverlap = Ed;
  var Oe = W.empty,
    As = class t {
      constructor(e) {
        this.members = e;
      }
      map(e, n) {
        let r = this.members.map((o) => o.map(e, n, Xn));
        return t.from(r);
      }
      forChild(e, n) {
        if (n.isLeaf) return W.empty;
        let r = [];
        for (let o = 0; o < this.members.length; o++) {
          let i = this.members[o].forChild(e, n);
          i != Oe && (i instanceof t ? (r = r.concat(i.members)) : r.push(i));
        }
        return t.from(r);
      }
      eq(e) {
        if (!(e instanceof t) || e.members.length != this.members.length) return !1;
        for (let n = 0; n < this.members.length; n++)
          if (!this.members[n].eq(e.members[n])) return !1;
        return !0;
      }
      locals(e) {
        let n,
          r = !0;
        for (let o = 0; o < this.members.length; o++) {
          let i = this.members[o].localsInner(e);
          if (i.length)
            if (!n) n = i;
            else {
              r && ((n = n.slice()), (r = !1));
              for (let s = 0; s < i.length; s++) n.push(i[s]);
            }
        }
        return n ? Ed(r ? n : n.sort(Qn)) : _r;
      }
      static from(e) {
        switch (e.length) {
          case 0:
            return Oe;
          case 1:
            return e[0];
          default:
            return new t(
              e.every((n) => n instanceof W)
                ? e
                : e.reduce((n, r) => n.concat(r instanceof W ? r : r.members), [])
            );
        }
      }
      forEachSet(e) {
        for (let n = 0; n < this.members.length; n++) this.members[n].forEachSet(e);
      }
    };
  function VS(t, e, n, r, o, i, s) {
    let l = t.slice();
    for (let c = 0, d = i; c < n.maps.length; c++) {
      let u = 0;
      (n.maps[c].forEach((f, h, p, m) => {
        let g = m - p - (h - f);
        for (let y = 0; y < l.length; y += 3) {
          let b = l[y + 1];
          if (b < 0 || f > b + d - u) continue;
          let x = l[y] + d - u;
          h >= x ? (l[y + 1] = f <= x ? -2 : -1) : f >= d && g && ((l[y] += g), (l[y + 1] += g));
        }
        u += g;
      }),
        (d = n.maps[c].map(d, -1)));
    }
    let a = !1;
    for (let c = 0; c < l.length; c += 3)
      if (l[c + 1] < 0) {
        if (l[c + 1] == -2) {
          ((a = !0), (l[c + 1] = -1));
          continue;
        }
        let d = n.map(t[c] + i),
          u = d - o;
        if (u < 0 || u >= r.content.size) {
          a = !0;
          continue;
        }
        let f = n.map(t[c + 1] + i, -1),
          h = f - o,
          { index: p, offset: m } = r.content.findIndex(u),
          g = r.maybeChild(p);
        if (g && m == u && m + g.nodeSize == h) {
          let y = l[c + 2].mapInner(n, g, d + 1, t[c] + i + 1, s);
          y != Oe ? ((l[c] = u), (l[c + 1] = h), (l[c + 2] = y)) : ((l[c + 1] = -2), (a = !0));
        } else a = !0;
      }
    if (a) {
      let c = WS(l, t, e, n, o, i, s),
        d = Ns(c, r, 0, s);
      e = d.local;
      for (let u = 0; u < l.length; u += 3) l[u + 1] < 0 && (l.splice(u, 3), (u -= 3));
      for (let u = 0, f = 0; u < d.children.length; u += 3) {
        let h = d.children[u];
        for (; f < l.length && l[f] < h; ) f += 3;
        l.splice(f, 0, d.children[u], d.children[u + 1], d.children[u + 2]);
      }
    }
    return new W(e.sort(Qn), l);
  }
  function Wm(t, e) {
    if (!e || !t.length) return t;
    let n = [];
    for (let r = 0; r < t.length; r++) {
      let o = t[r];
      n.push(new K(o.from + e, o.to + e, o.type));
    }
    return n;
  }
  function WS(t, e, n, r, o, i, s) {
    function l(a, c) {
      for (let d = 0; d < a.local.length; d++) {
        let u = a.local[d].map(r, o, c);
        u ? n.push(u) : s.onRemove && s.onRemove(a.local[d].spec);
      }
      for (let d = 0; d < a.children.length; d += 3) l(a.children[d + 2], a.children[d] + c + 1);
    }
    for (let a = 0; a < t.length; a += 3) t[a + 1] == -1 && l(t[a + 2], e[a] + i + 1);
    return n;
  }
  function jm(t, e, n) {
    if (e.isLeaf) return null;
    let r = n + e.nodeSize,
      o = null;
    for (let i = 0, s; i < t.length; i++)
      (s = t[i]) && s.from > n && s.to < r && ((o || (o = [])).push(s), (t[i] = null));
    return o;
  }
  function Km(t) {
    let e = [];
    for (let n = 0; n < t.length; n++) t[n] != null && e.push(t[n]);
    return e;
  }
  function Ns(t, e, n, r) {
    let o = [],
      i = !1;
    e.forEach((l, a) => {
      let c = jm(t, l, a + n);
      if (c) {
        i = !0;
        let d = Ns(c, l, n + a + 1, r);
        d != Oe && o.push(a, a + l.nodeSize, d);
      }
    });
    let s = Wm(i ? Km(t) : t, -n).sort(Qn);
    for (let l = 0; l < s.length; l++)
      s[l].type.valid(e, s[l]) || (r.onRemove && r.onRemove(s[l].spec), s.splice(l--, 1));
    return s.length || o.length ? new W(s, o) : Oe;
  }
  function Qn(t, e) {
    return t.from - e.from || t.to - e.to;
  }
  function Ed(t) {
    let e = t;
    for (let n = 0; n < e.length - 1; n++) {
      let r = e[n];
      if (r.from != r.to)
        for (let o = n + 1; o < e.length; o++) {
          let i = e[o];
          if (i.from == r.from) {
            i.to != r.to &&
              (e == t && (e = t.slice()),
              (e[o] = i.copy(i.from, r.to)),
              im(e, o + 1, i.copy(r.to, i.to)));
            continue;
          } else {
            i.from < r.to &&
              (e == t && (e = t.slice()),
              (e[n] = r.copy(r.from, i.from)),
              im(e, o, r.copy(i.from, r.to)));
            break;
          }
        }
    }
    return e;
  }
  function im(t, e, n) {
    for (; e < t.length && Qn(n, t[e]) > 0; ) e++;
    t.splice(e, 0, n);
  }
  function ed(t) {
    let e = [];
    return (
      t.someProp('decorations', (n) => {
        let r = n(t.state);
        r && r != Oe && e.push(r);
      }),
      t.cursorWrapper && e.push(W.create(t.state.doc, [t.cursorWrapper.deco])),
      As.from(e)
    );
  }
  var jS = {
      childList: !0,
      characterData: !0,
      characterDataOldValue: !0,
      attributes: !0,
      attributeOldValue: !0,
      subtree: !0,
    },
    KS = Ke && xn <= 11,
    bd = class {
      constructor() {
        ((this.anchorNode = null),
          (this.anchorOffset = 0),
          (this.focusNode = null),
          (this.focusOffset = 0));
      }
      set(e) {
        ((this.anchorNode = e.anchorNode),
          (this.anchorOffset = e.anchorOffset),
          (this.focusNode = e.focusNode),
          (this.focusOffset = e.focusOffset));
      }
      clear() {
        this.anchorNode = this.focusNode = null;
      }
      eq(e) {
        return (
          e.anchorNode == this.anchorNode &&
          e.anchorOffset == this.anchorOffset &&
          e.focusNode == this.focusNode &&
          e.focusOffset == this.focusOffset
        );
      }
    },
    wd = class {
      constructor(e, n) {
        ((this.view = e),
          (this.handleDOMChange = n),
          (this.queue = []),
          (this.flushingSoon = -1),
          (this.observer = null),
          (this.currentSelection = new bd()),
          (this.onCharData = null),
          (this.suppressingSelectionUpdates = !1),
          (this.lastChangedTextNode = null),
          (this.observer =
            window.MutationObserver &&
            new window.MutationObserver((r) => {
              for (let o = 0; o < r.length; o++) this.queue.push(r[o]);
              Ke &&
              xn <= 11 &&
              r.some(
                (o) =>
                  (o.type == 'childList' && o.removedNodes.length) ||
                  (o.type == 'characterData' && o.oldValue.length > o.target.nodeValue.length)
              )
                ? this.flushSoon()
                : this.flush();
            })),
          KS &&
            (this.onCharData = (r) => {
              (this.queue.push({ target: r.target, type: 'characterData', oldValue: r.prevValue }),
                this.flushSoon());
            }),
          (this.onSelectionChange = this.onSelectionChange.bind(this)));
      }
      flushSoon() {
        this.flushingSoon < 0 &&
          (this.flushingSoon = window.setTimeout(() => {
            ((this.flushingSoon = -1), this.flush());
          }, 20));
      }
      forceFlush() {
        this.flushingSoon > -1 &&
          (window.clearTimeout(this.flushingSoon), (this.flushingSoon = -1), this.flush());
      }
      start() {
        (this.observer && (this.observer.takeRecords(), this.observer.observe(this.view.dom, jS)),
          this.onCharData &&
            this.view.dom.addEventListener('DOMCharacterDataModified', this.onCharData),
          this.connectSelection());
      }
      stop() {
        if (this.observer) {
          let e = this.observer.takeRecords();
          if (e.length) {
            for (let n = 0; n < e.length; n++) this.queue.push(e[n]);
            window.setTimeout(() => this.flush(), 20);
          }
          this.observer.disconnect();
        }
        (this.onCharData &&
          this.view.dom.removeEventListener('DOMCharacterDataModified', this.onCharData),
          this.disconnectSelection());
      }
      connectSelection() {
        this.view.dom.ownerDocument.addEventListener('selectionchange', this.onSelectionChange);
      }
      disconnectSelection() {
        this.view.dom.ownerDocument.removeEventListener('selectionchange', this.onSelectionChange);
      }
      suppressSelectionUpdates() {
        ((this.suppressingSelectionUpdates = !0),
          setTimeout(() => (this.suppressingSelectionUpdates = !1), 50));
      }
      onSelectionChange() {
        if (Xp(this.view)) {
          if (this.suppressingSelectionUpdates) return Gt(this.view);
          if (Ke && xn <= 11 && !this.view.state.selection.empty) {
            let e = this.view.domSelectionRange();
            if (e.focusNode && Zn(e.focusNode, e.focusOffset, e.anchorNode, e.anchorOffset))
              return this.flushSoon();
          }
          this.flush();
        }
      }
      setCurSelection() {
        this.currentSelection.set(this.view.domSelectionRange());
      }
      ignoreSelectionChange(e) {
        if (!e.focusNode) return !0;
        let n = new Set(),
          r;
        for (let i = e.focusNode; i; i = $r(i)) n.add(i);
        for (let i = e.anchorNode; i; i = $r(i))
          if (n.has(i)) {
            r = i;
            break;
          }
        let o = r && this.view.docView.nearestDesc(r);
        if (
          o &&
          o.ignoreMutation({ type: 'selection', target: r.nodeType == 3 ? r.parentNode : r })
        )
          return (this.setCurSelection(), !0);
      }
      pendingRecords() {
        if (this.observer) for (let e of this.observer.takeRecords()) this.queue.push(e);
        return this.queue;
      }
      flush() {
        let { view: e } = this;
        if (!e.docView || this.flushingSoon > -1) return;
        let n = this.pendingRecords();
        n.length && (this.queue = []);
        let r = e.domSelectionRange(),
          o =
            !this.suppressingSelectionUpdates &&
            !this.currentSelection.eq(r) &&
            Xp(e) &&
            !this.ignoreSelectionChange(r),
          i = -1,
          s = -1,
          l = !1,
          a = [];
        if (e.editable)
          for (let d = 0; d < n.length; d++) {
            let u = this.registerMutation(n[d], a);
            u &&
              ((i = i < 0 ? u.from : Math.min(u.from, i)),
              (s = s < 0 ? u.to : Math.max(u.to, s)),
              u.typeOver && (l = !0));
          }
        if (lt && a.length) {
          let d = a.filter((u) => u.nodeName == 'BR');
          if (d.length == 2) {
            let [u, f] = d;
            u.parentNode && u.parentNode.parentNode == f.parentNode ? f.remove() : u.remove();
          } else {
            let { focusNode: u } = this.currentSelection;
            for (let f of d) {
              let h = f.parentNode;
              h && h.nodeName == 'LI' && (!u || JS(e, u) != h) && f.remove();
            }
          }
        } else if (
          (we || De) &&
          a.some((d) => d.nodeName == 'BR') &&
          (e.input.lastKeyCode == 8 || e.input.lastKeyCode == 46)
        ) {
          for (let d of a)
            if (d.nodeName == 'BR' && d.parentNode) {
              let u = d.nextSibling;
              u && u.nodeType == 1 && u.contentEditable == 'false' && d.parentNode.removeChild(d);
            }
        }
        let c = null;
        i < 0 &&
        o &&
        e.input.lastFocus > Date.now() - 200 &&
        Math.max(e.input.lastTouch, e.input.lastClick.time) < Date.now() - 300 &&
        Is(r) &&
        (c = kd(e)) &&
        c.eq(D.near(e.state.doc.resolve(0), 1))
          ? ((e.input.lastFocus = 0), Gt(e), this.currentSelection.set(r), e.scrollToSelection())
          : (i > -1 || o) &&
            (i > -1 && (e.docView.markDirty(i, s), qS(e)),
            this.handleDOMChange(i, s, l, a),
            e.docView && e.docView.dirty
              ? e.updateState(e.state)
              : this.currentSelection.eq(r) || Gt(e),
            this.currentSelection.set(r));
      }
      registerMutation(e, n) {
        if (n.indexOf(e.target) > -1) return null;
        let r = this.view.docView.nearestDesc(e.target);
        if (
          (e.type == 'attributes' &&
            (r == this.view.docView ||
              e.attributeName == 'contenteditable' ||
              (e.attributeName == 'style' && !e.oldValue && !e.target.getAttribute('style')))) ||
          !r ||
          r.ignoreMutation(e)
        )
          return null;
        if (e.type == 'childList') {
          for (let d = 0; d < e.addedNodes.length; d++) {
            let u = e.addedNodes[d];
            (n.push(u), u.nodeType == 3 && (this.lastChangedTextNode = u));
          }
          if (r.contentDOM && r.contentDOM != r.dom && !r.contentDOM.contains(e.target))
            return { from: r.posBefore, to: r.posAfter };
          let o = e.previousSibling,
            i = e.nextSibling;
          if (Ke && xn <= 11 && e.addedNodes.length)
            for (let d = 0; d < e.addedNodes.length; d++) {
              let { previousSibling: u, nextSibling: f } = e.addedNodes[d];
              ((!u || Array.prototype.indexOf.call(e.addedNodes, u) < 0) && (o = u),
                (!f || Array.prototype.indexOf.call(e.addedNodes, f) < 0) && (i = f));
            }
          let s = o && o.parentNode == e.target ? Ce(o) + 1 : 0,
            l = r.localPosFromDOM(e.target, s, -1),
            a = i && i.parentNode == e.target ? Ce(i) : e.target.childNodes.length,
            c = r.localPosFromDOM(e.target, a, 1);
          return { from: l, to: c };
        } else
          return e.type == 'attributes'
            ? { from: r.posAtStart - r.border, to: r.posAtEnd + r.border }
            : ((this.lastChangedTextNode = e.target),
              { from: r.posAtStart, to: r.posAtEnd, typeOver: e.target.nodeValue == e.oldValue });
      }
    },
    sm = new WeakMap(),
    lm = !1;
  function qS(t) {
    if (
      !sm.has(t) &&
      (sm.set(t, null),
      ['normal', 'nowrap', 'pre-line'].indexOf(getComputedStyle(t.dom).whiteSpace) !== -1)
    ) {
      if (((t.requiresGeckoHackNode = lt), lm)) return;
      (console.warn(
        "ProseMirror expects the CSS white-space property to be set, preferably to 'pre-wrap'. It is recommended to load style/prosemirror.css from the prosemirror-view package."
      ),
        (lm = !0));
    }
  }
  function am(t, e) {
    let n = e.startContainer,
      r = e.startOffset,
      o = e.endContainer,
      i = e.endOffset,
      s = t.domAtPos(t.state.selection.anchor);
    return (
      Zn(s.node, s.offset, o, i) && ([n, r, o, i] = [o, i, n, r]),
      { anchorNode: n, anchorOffset: r, focusNode: o, focusOffset: i }
    );
  }
  function YS(t, e) {
    if (e.getComposedRanges) {
      let o = e.getComposedRanges(t.root)[0];
      if (o) return am(t, o);
    }
    let n;
    function r(o) {
      (o.preventDefault(), o.stopImmediatePropagation(), (n = o.getTargetRanges()[0]));
    }
    return (
      t.dom.addEventListener('beforeinput', r, !0),
      document.execCommand('indent'),
      t.dom.removeEventListener('beforeinput', r, !0),
      n ? am(t, n) : null
    );
  }
  function JS(t, e) {
    for (let n = e.parentNode; n && n != t.dom; n = n.parentNode) {
      let r = t.docView.nearestDesc(n, !0);
      if (r && r.node.isBlock) return n;
    }
    return null;
  }
  function GS(t, e, n) {
    let { node: r, fromOffset: o, toOffset: i, from: s, to: l } = t.docView.parseRange(e, n),
      a = t.domSelectionRange(),
      c,
      d = a.anchorNode;
    if (
      (d &&
        t.dom.contains(d.nodeType == 1 ? d : d.parentNode) &&
        ((c = [{ node: d, offset: a.anchorOffset }]),
        Is(a) || c.push({ node: a.focusNode, offset: a.focusOffset })),
      we && t.input.lastKeyCode === 8)
    )
      for (let g = i; g > o; g--) {
        let y = r.childNodes[g - 1],
          b = y.pmViewDesc;
        if (y.nodeName == 'BR' && !b) {
          i = g;
          break;
        }
        if (!b || b.size) break;
      }
    let u = t.state.doc,
      f = t.someProp('domParser') || St.fromSchema(t.state.schema),
      h = u.resolve(s),
      p = null,
      m = f.parse(r, {
        topNode: h.parent,
        topMatch: h.parent.contentMatchAt(h.index()),
        topOpen: !0,
        from: o,
        to: i,
        preserveWhitespace: h.parent.type.whitespace == 'pre' ? 'full' : !0,
        findPositions: c,
        ruleFromNode: XS,
        context: h,
      });
    if (c && c[0].pos != null) {
      let g = c[0].pos,
        y = c[1] && c[1].pos;
      (y == null && (y = g), (p = { anchor: g + s, head: y + s }));
    }
    return { doc: m, sel: p, from: s, to: l };
  }
  function XS(t) {
    let e = t.pmViewDesc;
    if (e) return e.parseRule();
    if (t.nodeName == 'BR' && t.parentNode) {
      if (De && /^(ul|ol)$/i.test(t.parentNode.nodeName)) {
        let n = document.createElement('div');
        return (n.appendChild(document.createElement('li')), { skip: n });
      } else if (t.parentNode.lastChild == t || (De && /^(tr|table)$/i.test(t.parentNode.nodeName)))
        return { ignore: !0 };
    } else if (t.nodeName == 'IMG' && t.getAttribute('mark-placeholder')) return { ignore: !0 };
    return null;
  }
  var QS =
    /^(a|abbr|acronym|b|bd[io]|big|br|button|cite|code|data(list)?|del|dfn|em|i|img|ins|kbd|label|map|mark|meter|output|q|ruby|s|samp|small|span|strong|su[bp]|time|u|tt|var)$/i;
  function ZS(t, e, n, r, o) {
    let i = t.input.compositionPendingChanges || (t.composing ? t.input.compositionID : 0);
    if (((t.input.compositionPendingChanges = 0), e < 0)) {
      let v = t.input.lastSelectionTime > Date.now() - 50 ? t.input.lastSelectionOrigin : null,
        P = kd(t, v);
      if (P && !t.state.selection.eq(P)) {
        if (
          we &&
          Jt &&
          t.input.lastKeyCode === 13 &&
          Date.now() - 100 < t.input.lastKeyCodeTime &&
          t.someProp('handleKeyDown', (V) => V(t, qn(13, 'Enter')))
        )
          return;
        let _ = t.state.tr.setSelection(P);
        (v == 'pointer' ? _.setMeta('pointer', !0) : v == 'key' && _.scrollIntoView(),
          i && _.setMeta('composition', i),
          t.dispatch(_));
      }
      return;
    }
    let s = t.state.doc.resolve(e),
      l = s.sharedDepth(n);
    ((e = s.before(l + 1)), (n = t.state.doc.resolve(n).after(l + 1)));
    let a = t.state.selection,
      c = GS(t, e, n),
      d = t.state.doc,
      u = d.slice(c.from, c.to),
      f,
      h;
    (t.input.lastKeyCode === 8 && Date.now() - 100 < t.input.lastKeyCodeTime
      ? ((f = t.state.selection.to), (h = 'end'))
      : ((f = t.state.selection.from), (h = 'start')),
      (t.input.lastKeyCode = null));
    let p = n1(u.content, c.doc.content, c.from, f, h);
    if (
      (p && t.input.domChangeCount++,
      ((zr && t.input.lastIOSEnter > Date.now() - 225) || Jt) &&
        o.some((v) => v.nodeType == 1 && !QS.test(v.nodeName)) &&
        (!p || p.endA >= p.endB) &&
        t.someProp('handleKeyDown', (v) => v(t, qn(13, 'Enter'))))
    ) {
      t.input.lastIOSEnter = 0;
      return;
    }
    if (!p)
      if (
        r &&
        a instanceof T &&
        !a.empty &&
        a.$head.sameParent(a.$anchor) &&
        !t.composing &&
        !(c.sel && c.sel.anchor != c.sel.head)
      )
        p = { start: a.from, endA: a.to, endB: a.to };
      else {
        if (c.sel) {
          let v = cm(t, t.state.doc, c.sel);
          if (v && !v.eq(t.state.selection)) {
            let P = t.state.tr.setSelection(v);
            (i && P.setMeta('composition', i), t.dispatch(P));
          }
        }
        return;
      }
    (t.state.selection.from < t.state.selection.to &&
      p.start == p.endB &&
      t.state.selection instanceof T &&
      (p.start > t.state.selection.from &&
      p.start <= t.state.selection.from + 2 &&
      t.state.selection.from >= c.from
        ? (p.start = t.state.selection.from)
        : p.endA < t.state.selection.to &&
          p.endA >= t.state.selection.to - 2 &&
          t.state.selection.to <= c.to &&
          ((p.endB += t.state.selection.to - p.endA), (p.endA = t.state.selection.to))),
      Ke &&
        xn <= 11 &&
        p.endB == p.start + 1 &&
        p.endA == p.start &&
        p.start > c.from &&
        c.doc.textBetween(p.start - c.from - 1, p.start - c.from + 1) == ' \xA0' &&
        (p.start--, p.endA--, p.endB--));
    let m = c.doc.resolveNoCache(p.start - c.from),
      g = c.doc.resolveNoCache(p.endB - c.from),
      y = d.resolve(p.start),
      b = m.sameParent(g) && m.parent.inlineContent && y.end() >= p.endA;
    if (
      ((zr &&
        t.input.lastIOSEnter > Date.now() - 225 &&
        (!b || o.some((v) => v.nodeName == 'DIV' || v.nodeName == 'P'))) ||
        (!b &&
          m.pos < c.doc.content.size &&
          (!m.sameParent(g) || !m.parent.inlineContent) &&
          m.pos < g.pos &&
          !/\S/.test(c.doc.textBetween(m.pos, g.pos, '', '')))) &&
      t.someProp('handleKeyDown', (v) => v(t, qn(13, 'Enter')))
    ) {
      t.input.lastIOSEnter = 0;
      return;
    }
    if (
      t.state.selection.anchor > p.start &&
      t1(d, p.start, p.endA, m, g) &&
      t.someProp('handleKeyDown', (v) => v(t, qn(8, 'Backspace')))
    ) {
      Jt && we && t.domObserver.suppressSelectionUpdates();
      return;
    }
    (we && p.endB == p.start && (t.input.lastChromeDelete = Date.now()),
      Jt &&
        !b &&
        m.start() != g.start() &&
        g.parentOffset == 0 &&
        m.depth == g.depth &&
        c.sel &&
        c.sel.anchor == c.sel.head &&
        c.sel.head == p.endA &&
        ((p.endB -= 2),
        (g = c.doc.resolveNoCache(p.endB - c.from)),
        setTimeout(() => {
          t.someProp('handleKeyDown', function (v) {
            return v(t, qn(13, 'Enter'));
          });
        }, 20)));
    let x = p.start,
      M = p.endA,
      S = (v) => {
        let P = v || t.state.tr.replace(x, M, c.doc.slice(p.start - c.from, p.endB - c.from));
        if (c.sel) {
          let _ = cm(t, P.doc, c.sel);
          _ &&
            !(
              (we &&
                t.composing &&
                _.empty &&
                (p.start != p.endB || t.input.lastChromeDelete < Date.now() - 100) &&
                (_.head == x || _.head == P.mapping.map(M) - 1)) ||
              (Ke && _.empty && _.head == x)
            ) &&
            P.setSelection(_);
        }
        return (i && P.setMeta('composition', i), P.scrollIntoView());
      },
      O;
    if (b)
      if (m.pos == g.pos) {
        Ke &&
          xn <= 11 &&
          m.parentOffset == 0 &&
          (t.domObserver.suppressSelectionUpdates(), setTimeout(() => Gt(t), 20));
        let v = S(t.state.tr.delete(x, M)),
          P = d.resolve(p.start).marksAcross(d.resolve(p.endA));
        (P && v.ensureMarks(P), t.dispatch(v));
      } else if (
        p.endA == p.endB &&
        (O = e1(
          m.parent.content.cut(m.parentOffset, g.parentOffset),
          y.parent.content.cut(y.parentOffset, p.endA - y.start())
        ))
      ) {
        let v = S(t.state.tr);
        (O.type == 'add' ? v.addMark(x, M, O.mark) : v.removeMark(x, M, O.mark), t.dispatch(v));
      } else if (
        m.parent.child(m.index()).isText &&
        m.index() == g.index() - (g.textOffset ? 0 : 1)
      ) {
        let v = m.parent.textBetween(m.parentOffset, g.parentOffset),
          P = () => S(t.state.tr.insertText(v, x, M));
        t.someProp('handleTextInput', (_) => _(t, x, M, v, P)) || t.dispatch(P());
      } else t.dispatch(S());
    else t.dispatch(S());
  }
  function cm(t, e, n) {
    return Math.max(n.anchor, n.head) > e.content.size
      ? null
      : Sd(t, e.resolve(n.anchor), e.resolve(n.head));
  }
  function e1(t, e) {
    let n = t.firstChild.marks,
      r = e.firstChild.marks,
      o = n,
      i = r,
      s,
      l,
      a;
    for (let d = 0; d < r.length; d++) o = r[d].removeFromSet(o);
    for (let d = 0; d < n.length; d++) i = n[d].removeFromSet(i);
    if (o.length == 1 && i.length == 0)
      ((l = o[0]), (s = 'add'), (a = (d) => d.mark(l.addToSet(d.marks))));
    else if (o.length == 0 && i.length == 1)
      ((l = i[0]), (s = 'remove'), (a = (d) => d.mark(l.removeFromSet(d.marks))));
    else return null;
    let c = [];
    for (let d = 0; d < e.childCount; d++) c.push(a(e.child(d)));
    if (w.from(c).eq(t)) return { mark: l, type: s };
  }
  function t1(t, e, n, r, o) {
    if (n - e <= o.pos - r.pos || td(r, !0, !1) < o.pos) return !1;
    let i = t.resolve(e);
    if (!r.parent.isTextblock) {
      let l = i.nodeAfter;
      return l != null && n == e + l.nodeSize;
    }
    if (i.parentOffset < i.parent.content.size || !i.parent.isTextblock) return !1;
    let s = t.resolve(td(i, !0, !0));
    return !s.parent.isTextblock || s.pos > n || td(s, !0, !1) < n
      ? !1
      : r.parent.content.cut(r.parentOffset).eq(s.parent.content);
  }
  function td(t, e, n) {
    let r = t.depth,
      o = e ? t.end() : t.pos;
    for (; r > 0 && (e || t.indexAfter(r) == t.node(r).childCount); ) (r--, o++, (e = !1));
    if (n) {
      let i = t.node(r).maybeChild(t.indexAfter(r));
      for (; i && !i.isLeaf; ) ((i = i.firstChild), o++);
    }
    return o;
  }
  function n1(t, e, n, r, o) {
    let i = t.findDiffStart(e, n);
    if (i == null) return null;
    let { a: s, b: l } = t.findDiffEnd(e, n + t.size, n + e.size);
    if (o == 'end') {
      let a = Math.max(0, i - Math.min(s, l));
      r -= s + a - i;
    }
    if (s < i && t.size < e.size) {
      let a = r <= i && r >= s ? i - r : 0;
      ((i -= a),
        i && i < e.size && dm(e.textBetween(i - 1, i + 1)) && (i += a ? 1 : -1),
        (l = i + (l - s)),
        (s = i));
    } else if (l < i) {
      let a = r <= i && r >= l ? i - r : 0;
      ((i -= a),
        i && i < t.size && dm(t.textBetween(i - 1, i + 1)) && (i += a ? 1 : -1),
        (s = i + (s - l)),
        (l = i));
    }
    return { start: i, endA: s, endB: l };
  }
  function dm(t) {
    if (t.length != 2) return !1;
    let e = t.charCodeAt(0),
      n = t.charCodeAt(1);
    return e >= 56320 && e <= 57343 && n >= 55296 && n <= 56319;
  }
  var jo = class {
    constructor(e, n) {
      ((this._root = null),
        (this.focused = !1),
        (this.trackWrites = null),
        (this.mounted = !1),
        (this.markCursor = null),
        (this.cursorWrapper = null),
        (this.lastSelectedViewDesc = void 0),
        (this.input = new pd()),
        (this.prevDirectPlugins = []),
        (this.pluginViews = []),
        (this.requiresGeckoHackNode = !1),
        (this.dragging = null),
        (this._props = n),
        (this.state = n.state),
        (this.directPlugins = n.plugins || []),
        this.directPlugins.forEach(mm),
        (this.dispatch = this.dispatch.bind(this)),
        (this.dom = (e && e.mount) || document.createElement('div')),
        e &&
          (e.appendChild
            ? e.appendChild(this.dom)
            : typeof e == 'function'
              ? e(this.dom)
              : e.mount && (this.mounted = !0)),
        (this.editable = hm(this)),
        fm(this),
        (this.nodeViews = pm(this)),
        (this.docView = jp(this.state.doc, um(this), ed(this), this.dom, this)),
        (this.domObserver = new wd(this, (r, o, i, s) => ZS(this, r, o, i, s))),
        this.domObserver.start(),
        CS(this),
        this.updatePluginViews());
    }
    get composing() {
      return this.input.composing;
    }
    get props() {
      if (this._props.state != this.state) {
        let e = this._props;
        this._props = {};
        for (let n in e) this._props[n] = e[n];
        this._props.state = this.state;
      }
      return this._props;
    }
    update(e) {
      e.handleDOMEvents != this._props.handleDOMEvents && md(this);
      let n = this._props;
      ((this._props = e),
        e.plugins && (e.plugins.forEach(mm), (this.directPlugins = e.plugins)),
        this.updateStateInner(e.state, n));
    }
    setProps(e) {
      let n = {};
      for (let r in this._props) n[r] = this._props[r];
      n.state = this.state;
      for (let r in e) n[r] = e[r];
      this.update(n);
    }
    updateState(e) {
      this.updateStateInner(e, this._props);
    }
    updateStateInner(e, n) {
      var r;
      let o = this.state,
        i = !1,
        s = !1;
      (e.storedMarks && this.composing && (Hm(this), (s = !0)), (this.state = e));
      let l = o.plugins != e.plugins || this._props.plugins != n.plugins;
      if (l || this._props.plugins != n.plugins || this._props.nodeViews != n.nodeViews) {
        let h = pm(this);
        o1(h, this.nodeViews) && ((this.nodeViews = h), (i = !0));
      }
      ((l || n.handleDOMEvents != this._props.handleDOMEvents) && md(this),
        (this.editable = hm(this)),
        fm(this));
      let a = ed(this),
        c = um(this),
        d =
          o.plugins != e.plugins && !o.doc.eq(e.doc)
            ? 'reset'
            : e.scrollToSelection > o.scrollToSelection
              ? 'to selection'
              : 'preserve',
        u = i || !this.docView.matchesNode(e.doc, c, a);
      (u || !e.selection.eq(o.selection)) && (s = !0);
      let f = d == 'preserve' && s && this.dom.style.overflowAnchor == null && Hk(this);
      if (s) {
        this.domObserver.stop();
        let h =
          u &&
          (Ke || we) &&
          !this.composing &&
          !o.selection.empty &&
          !e.selection.empty &&
          r1(o.selection, e.selection);
        if (u) {
          let p = we ? (this.trackWrites = this.domSelectionRange().focusNode) : null;
          (this.composing && (this.input.compositionNode = _S(this)),
            (i || !this.docView.update(e.doc, c, a, this)) &&
              (this.docView.updateOuterDeco(c),
              this.docView.destroy(),
              (this.docView = jp(e.doc, c, a, this.dom, this))),
            p && !this.trackWrites && (h = !0));
        }
        (h ||
        !(
          this.input.mouseDown &&
          this.domObserver.currentSelection.eq(this.domSelectionRange()) &&
          aS(this)
        )
          ? Gt(this, h)
          : (Nm(this, e.selection), this.domObserver.setCurSelection()),
          this.domObserver.start());
      }
      (this.updatePluginViews(o),
        !((r = this.dragging) === null || r === void 0) &&
          r.node &&
          !o.doc.eq(e.doc) &&
          this.updateDraggedNode(this.dragging, o),
        d == 'reset'
          ? (this.dom.scrollTop = 0)
          : d == 'to selection'
            ? this.scrollToSelection()
            : f && Fk(f));
    }
    scrollToSelection() {
      let e = this.domSelectionRange().focusNode;
      if (!(!e || !this.dom.contains(e.nodeType == 1 ? e : e.parentNode))) {
        if (!this.someProp('handleScrollToSelection', (n) => n(this)))
          if (this.state.selection instanceof N) {
            let n = this.docView.domAfterPos(this.state.selection.from);
            n.nodeType == 1 && zp(this, n.getBoundingClientRect(), e);
          } else zp(this, this.coordsAtPos(this.state.selection.head, 1), e);
      }
    }
    destroyPluginViews() {
      let e;
      for (; (e = this.pluginViews.pop()); ) e.destroy && e.destroy();
    }
    updatePluginViews(e) {
      if (!e || e.plugins != this.state.plugins || this.directPlugins != this.prevDirectPlugins) {
        ((this.prevDirectPlugins = this.directPlugins), this.destroyPluginViews());
        for (let n = 0; n < this.directPlugins.length; n++) {
          let r = this.directPlugins[n];
          r.spec.view && this.pluginViews.push(r.spec.view(this));
        }
        for (let n = 0; n < this.state.plugins.length; n++) {
          let r = this.state.plugins[n];
          r.spec.view && this.pluginViews.push(r.spec.view(this));
        }
      } else
        for (let n = 0; n < this.pluginViews.length; n++) {
          let r = this.pluginViews[n];
          r.update && r.update(this, e);
        }
    }
    updateDraggedNode(e, n) {
      let r = e.node,
        o = -1;
      if (this.state.doc.nodeAt(r.from) == r.node) o = r.from;
      else {
        let i = r.from + (this.state.doc.content.size - n.doc.content.size);
        (i > 0 && this.state.doc.nodeAt(i)) == r.node && (o = i);
      }
      this.dragging = new vs(e.slice, e.move, o < 0 ? void 0 : N.create(this.state.doc, o));
    }
    someProp(e, n) {
      let r = this._props && this._props[e],
        o;
      if (r != null && (o = n ? n(r) : r)) return o;
      for (let s = 0; s < this.directPlugins.length; s++) {
        let l = this.directPlugins[s].props[e];
        if (l != null && (o = n ? n(l) : l)) return o;
      }
      let i = this.state.plugins;
      if (i)
        for (let s = 0; s < i.length; s++) {
          let l = i[s].props[e];
          if (l != null && (o = n ? n(l) : l)) return o;
        }
    }
    hasFocus() {
      if (Ke) {
        let e = this.root.activeElement;
        if (e == this.dom) return !0;
        if (!e || !this.dom.contains(e)) return !1;
        for (; e && this.dom != e && this.dom.contains(e); ) {
          if (e.contentEditable == 'false') return !1;
          e = e.parentElement;
        }
        return !0;
      }
      return this.root.activeElement == this.dom;
    }
    focus() {
      (this.domObserver.stop(), this.editable && Vk(this.dom), Gt(this), this.domObserver.start());
    }
    get root() {
      let e = this._root;
      if (e == null) {
        for (let n = this.dom.parentNode; n; n = n.parentNode)
          if (n.nodeType == 9 || (n.nodeType == 11 && n.host))
            return (
              n.getSelection ||
                (Object.getPrototypeOf(n).getSelection = () => n.ownerDocument.getSelection()),
              (this._root = n)
            );
      }
      return e || document;
    }
    updateRoot() {
      this._root = null;
    }
    posAtCoords(e) {
      return Yk(this, e);
    }
    coordsAtPos(e, n = 1) {
      return Cm(this, e, n);
    }
    domAtPos(e, n = 0) {
      return this.docView.domFromPos(e, n);
    }
    nodeDOM(e) {
      let n = this.docView.descAt(e);
      return n ? n.nodeDOM : null;
    }
    posAtDOM(e, n, r = -1) {
      let o = this.docView.posFromDOM(e, n, r);
      if (o == null) throw new RangeError('DOM position not inside the editor');
      return o;
    }
    endOfTextblock(e, n) {
      return Zk(this, n || this.state, e);
    }
    pasteHTML(e, n) {
      return Vo(this, '', e, !1, n || new ClipboardEvent('paste'));
    }
    pasteText(e, n) {
      return Vo(this, e, null, !0, n || new ClipboardEvent('paste'));
    }
    serializeForClipboard(e) {
      return Cd(this, e);
    }
    destroy() {
      this.docView &&
        (MS(this),
        this.destroyPluginViews(),
        this.mounted
          ? (this.docView.update(this.state.doc, [], ed(this), this), (this.dom.textContent = ''))
          : this.dom.parentNode && this.dom.parentNode.removeChild(this.dom),
        this.docView.destroy(),
        (this.docView = null),
        Ok());
    }
    get isDestroyed() {
      return this.docView == null;
    }
    dispatchEvent(e) {
      return vS(this, e);
    }
    domSelectionRange() {
      let e = this.domSelection();
      return e
        ? (De &&
            this.root.nodeType === 11 &&
            _k(this.dom.ownerDocument) == this.dom &&
            YS(this, e)) ||
            e
        : { focusNode: null, focusOffset: 0, anchorNode: null, anchorOffset: 0 };
    }
    domSelection() {
      return this.root.getSelection();
    }
  };
  jo.prototype.dispatch = function (t) {
    let e = this._props.dispatchTransaction;
    e ? e.call(this, t) : this.updateState(this.state.apply(t));
  };
  function um(t) {
    let e = Object.create(null);
    return (
      (e.class = 'ProseMirror'),
      (e.contenteditable = String(t.editable)),
      t.someProp('attributes', (n) => {
        if ((typeof n == 'function' && (n = n(t.state)), n))
          for (let r in n)
            r == 'class'
              ? (e.class += ' ' + n[r])
              : r == 'style'
                ? (e.style = (e.style ? e.style + ';' : '') + n[r])
                : !e[r] && r != 'contenteditable' && r != 'nodeName' && (e[r] = String(n[r]));
      }),
      e.translate || (e.translate = 'no'),
      [K.node(0, t.state.doc.content.size, e)]
    );
  }
  function fm(t) {
    if (t.markCursor) {
      let e = document.createElement('img');
      ((e.className = 'ProseMirror-separator'),
        e.setAttribute('mark-placeholder', 'true'),
        e.setAttribute('alt', ''),
        (t.cursorWrapper = {
          dom: e,
          deco: K.widget(t.state.selection.from, e, { raw: !0, marks: t.markCursor }),
        }));
    } else t.cursorWrapper = null;
  }
  function hm(t) {
    return !t.someProp('editable', (e) => e(t.state) === !1);
  }
  function r1(t, e) {
    let n = Math.min(t.$anchor.sharedDepth(t.head), e.$anchor.sharedDepth(e.head));
    return t.$anchor.start(n) != e.$anchor.start(n);
  }
  function pm(t) {
    let e = Object.create(null);
    function n(r) {
      for (let o in r) Object.prototype.hasOwnProperty.call(e, o) || (e[o] = r[o]);
    }
    return (t.someProp('nodeViews', n), t.someProp('markViews', n), e);
  }
  function o1(t, e) {
    let n = 0,
      r = 0;
    for (let o in t) {
      if (t[o] != e[o]) return !0;
      n++;
    }
    for (let o in e) r++;
    return n != r;
  }
  function mm(t) {
    if (t.spec.state || t.spec.filterTransaction || t.spec.appendTransaction)
      throw new RangeError('Plugins passed directly to the view must not have a state component');
  }
  var Xt = {
      8: 'Backspace',
      9: 'Tab',
      10: 'Enter',
      12: 'NumLock',
      13: 'Enter',
      16: 'Shift',
      17: 'Control',
      18: 'Alt',
      20: 'CapsLock',
      27: 'Escape',
      32: ' ',
      33: 'PageUp',
      34: 'PageDown',
      35: 'End',
      36: 'Home',
      37: 'ArrowLeft',
      38: 'ArrowUp',
      39: 'ArrowRight',
      40: 'ArrowDown',
      44: 'PrintScreen',
      45: 'Insert',
      46: 'Delete',
      59: ';',
      61: '=',
      91: 'Meta',
      92: 'Meta',
      106: '*',
      107: '+',
      108: ',',
      109: '-',
      110: '.',
      111: '/',
      144: 'NumLock',
      145: 'ScrollLock',
      160: 'Shift',
      161: 'Shift',
      162: 'Control',
      163: 'Control',
      164: 'Alt',
      165: 'Alt',
      173: '-',
      186: ';',
      187: '=',
      188: ',',
      189: '-',
      190: '.',
      191: '/',
      192: '`',
      219: '[',
      220: '\\',
      221: ']',
      222: "'",
    },
    Rs = {
      48: ')',
      49: '!',
      50: '@',
      51: '#',
      52: '$',
      53: '%',
      54: '^',
      55: '&',
      56: '*',
      57: '(',
      59: ':',
      61: '+',
      173: '_',
      186: ':',
      187: '+',
      188: '<',
      189: '_',
      190: '>',
      191: '?',
      192: '~',
      219: '{',
      220: '|',
      221: '}',
      222: '"',
    },
    i1 = typeof navigator < 'u' && /Mac/.test(navigator.platform),
    s1 =
      typeof navigator < 'u' &&
      /MSIE \d|Trident\/(?:[7-9]|\d{2,})\..*rv:(\d+)/.exec(navigator.userAgent);
  for (ce = 0; ce < 10; ce++) Xt[48 + ce] = Xt[96 + ce] = String(ce);
  var ce;
  for (ce = 1; ce <= 24; ce++) Xt[ce + 111] = 'F' + ce;
  var ce;
  for (ce = 65; ce <= 90; ce++)
    ((Xt[ce] = String.fromCharCode(ce + 32)), (Rs[ce] = String.fromCharCode(ce)));
  var ce;
  for (Ds in Xt) Rs.hasOwnProperty(Ds) || (Rs[Ds] = Xt[Ds]);
  var Ds;
  function qm(t) {
    var e =
        (i1 && t.metaKey && t.shiftKey && !t.ctrlKey && !t.altKey) ||
        (s1 && t.shiftKey && t.key && t.key.length == 1) ||
        t.key == 'Unidentified',
      n = (!e && t.key) || (t.shiftKey ? Rs : Xt)[t.keyCode] || t.key || 'Unidentified';
    return (
      n == 'Esc' && (n = 'Escape'),
      n == 'Del' && (n = 'Delete'),
      n == 'Left' && (n = 'ArrowLeft'),
      n == 'Up' && (n = 'ArrowUp'),
      n == 'Right' && (n = 'ArrowRight'),
      n == 'Down' && (n = 'ArrowDown'),
      n
    );
  }
  var l1 = typeof navigator < 'u' && /Mac|iP(hone|[oa]d)/.test(navigator.platform),
    a1 = typeof navigator < 'u' && /Win/.test(navigator.platform);
  function c1(t) {
    let e = t.split(/-(?!$)/),
      n = e[e.length - 1];
    n == 'Space' && (n = ' ');
    let r, o, i, s;
    for (let l = 0; l < e.length - 1; l++) {
      let a = e[l];
      if (/^(cmd|meta|m)$/i.test(a)) s = !0;
      else if (/^a(lt)?$/i.test(a)) r = !0;
      else if (/^(c|ctrl|control)$/i.test(a)) o = !0;
      else if (/^s(hift)?$/i.test(a)) i = !0;
      else if (/^mod$/i.test(a)) l1 ? (s = !0) : (o = !0);
      else throw new Error('Unrecognized modifier name: ' + a);
    }
    return (
      r && (n = 'Alt-' + n),
      o && (n = 'Ctrl-' + n),
      s && (n = 'Meta-' + n),
      i && (n = 'Shift-' + n),
      n
    );
  }
  function d1(t) {
    let e = Object.create(null);
    for (let n in t) e[c1(n)] = t[n];
    return e;
  }
  function Ad(t, e, n = !0) {
    return (
      e.altKey && (t = 'Alt-' + t),
      e.ctrlKey && (t = 'Ctrl-' + t),
      e.metaKey && (t = 'Meta-' + t),
      n && e.shiftKey && (t = 'Shift-' + t),
      t
    );
  }
  function Ym(t) {
    return new E({ props: { handleKeyDown: Yo(t) } });
  }
  function Yo(t) {
    let e = d1(t);
    return function (n, r) {
      let o = qm(r),
        i,
        s = e[Ad(o, r)];
      if (s && s(n.state, n.dispatch, n)) return !0;
      if (o.length == 1 && o != ' ') {
        if (r.shiftKey) {
          let l = e[Ad(o, r, !1)];
          if (l && l(n.state, n.dispatch, n)) return !0;
        }
        if (
          (r.altKey || r.metaKey || r.ctrlKey) &&
          !(a1 && r.ctrlKey && r.altKey) &&
          (i = Xt[r.keyCode]) &&
          i != o
        ) {
          let l = e[Ad(i, r)];
          if (l && l(n.state, n.dispatch, n)) return !0;
        }
      }
      return !1;
    };
  }
  var u1 = Object.defineProperty,
    Ld = (t, e) => {
      for (var n in e) u1(t, n, { get: e[n], enumerable: !0 });
    };
  function Hs(t) {
    let { state: e, transaction: n } = t,
      { selection: r } = n,
      { doc: o } = n,
      { storedMarks: i } = n;
    return {
      ...e,
      apply: e.apply.bind(e),
      applyTransaction: e.applyTransaction.bind(e),
      plugins: e.plugins,
      schema: e.schema,
      reconfigure: e.reconfigure.bind(e),
      toJSON: e.toJSON.bind(e),
      get storedMarks() {
        return i;
      },
      get selection() {
        return r;
      },
      get doc() {
        return o;
      },
      get tr() {
        return ((r = n.selection), (o = n.doc), (i = n.storedMarks), n);
      },
    };
  }
  var Fs = class {
      constructor(t) {
        ((this.editor = t.editor),
          (this.rawCommands = this.editor.extensionManager.commands),
          (this.customState = t.state));
      }
      get hasCustomState() {
        return !!this.customState;
      }
      get state() {
        return this.customState || this.editor.state;
      }
      get commands() {
        let { rawCommands: t, editor: e, state: n } = this,
          { view: r } = e,
          { tr: o } = n,
          i = this.buildProps(o);
        return Object.fromEntries(
          Object.entries(t).map(([s, l]) => [
            s,
            (...c) => {
              let d = l(...c)(i);
              return (!o.getMeta('preventDispatch') && !this.hasCustomState && r.dispatch(o), d);
            },
          ])
        );
      }
      get chain() {
        return () => this.createChain();
      }
      get can() {
        return () => this.createCan();
      }
      createChain(t, e = !0) {
        let { rawCommands: n, editor: r, state: o } = this,
          { view: i } = r,
          s = [],
          l = !!t,
          a = t || o.tr,
          c = () => (
            !l && e && !a.getMeta('preventDispatch') && !this.hasCustomState && i.dispatch(a),
            s.every((u) => u === !0)
          ),
          d = {
            ...Object.fromEntries(
              Object.entries(n).map(([u, f]) => [
                u,
                (...p) => {
                  let m = this.buildProps(a, e),
                    g = f(...p)(m);
                  return (s.push(g), d);
                },
              ])
            ),
            run: c,
          };
        return d;
      }
      createCan(t) {
        let { rawCommands: e, state: n } = this,
          r = !1,
          o = t || n.tr,
          i = this.buildProps(o, r);
        return {
          ...Object.fromEntries(
            Object.entries(e).map(([l, a]) => [l, (...c) => a(...c)({ ...i, dispatch: void 0 })])
          ),
          chain: () => this.createChain(o, r),
        };
      }
      buildProps(t, e = !0) {
        let { rawCommands: n, editor: r, state: o } = this,
          { view: i } = r,
          s = {
            tr: t,
            editor: r,
            view: i,
            state: Hs({ state: o, transaction: t }),
            dispatch: e ? () => {} : void 0,
            chain: () => this.createChain(t, e),
            can: () => this.createCan(t),
            get commands() {
              return Object.fromEntries(
                Object.entries(n).map(([l, a]) => [l, (...c) => a(...c)(s)])
              );
            },
          };
        return s;
      }
    },
    rg = {};
  Ld(rg, {
    blur: () => f1,
    clearContent: () => h1,
    clearNodes: () => p1,
    command: () => m1,
    createParagraphNear: () => g1,
    cut: () => y1,
    deleteCurrentNode: () => b1,
    deleteNode: () => w1,
    deleteRange: () => x1,
    deleteSelection: () => k1,
    enter: () => S1,
    exitCode: () => C1,
    extendMarkRange: () => M1,
    first: () => T1,
    focus: () => E1,
    forEach: () => A1,
    insertContent: () => N1,
    insertContentAt: () => D1,
    joinBackward: () => P1,
    joinDown: () => L1,
    joinForward: () => _1,
    joinItemBackward: () => B1,
    joinItemForward: () => $1,
    joinTextblockBackward: () => z1,
    joinTextblockForward: () => U1,
    joinUp: () => R1,
    keyboardShortcut: () => F1,
    lift: () => V1,
    liftEmptyBlock: () => W1,
    liftListItem: () => j1,
    newlineInCode: () => K1,
    resetAttributes: () => q1,
    scrollIntoView: () => Y1,
    selectAll: () => J1,
    selectNodeBackward: () => G1,
    selectNodeForward: () => X1,
    selectParentNode: () => Q1,
    selectTextblockEnd: () => Z1,
    selectTextblockStart: () => eC,
    setContent: () => tC,
    setMark: () => mC,
    setMeta: () => gC,
    setNode: () => yC,
    setNodeSelection: () => bC,
    setTextDirection: () => wC,
    setTextSelection: () => xC,
    sinkListItem: () => kC,
    splitBlock: () => SC,
    splitListItem: () => CC,
    toggleList: () => MC,
    toggleMark: () => TC,
    toggleNode: () => vC,
    toggleWrap: () => EC,
    undoInputRule: () => AC,
    unsetAllMarks: () => NC,
    unsetMark: () => IC,
    unsetTextDirection: () => OC,
    updateAttributes: () => DC,
    wrapIn: () => RC,
    wrapInList: () => LC,
  });
  var f1 =
      () =>
      ({ editor: t, view: e }) => (
        requestAnimationFrame(() => {
          var n;
          t.isDestroyed ||
            (e.dom.blur(), (n = window?.getSelection()) == null || n.removeAllRanges());
        }),
        !0
      ),
    h1 =
      (t = !0) =>
      ({ commands: e }) =>
        e.setContent('', { emitUpdate: t }),
    p1 =
      () =>
      ({ state: t, tr: e, dispatch: n }) => {
        let { selection: r } = e,
          { ranges: o } = r;
        return (
          n &&
            o.forEach(({ $from: i, $to: s }) => {
              t.doc.nodesBetween(i.pos, s.pos, (l, a) => {
                if (l.type.isText) return;
                let { doc: c, mapping: d } = e,
                  u = c.resolve(d.map(a)),
                  f = c.resolve(d.map(a + l.nodeSize)),
                  h = u.blockRange(f);
                if (!h) return;
                let p = Kt(h);
                if (l.type.isTextblock) {
                  let { defaultType: m } = u.parent.contentMatchAt(u.index());
                  e.setNodeMarkup(h.start, m);
                }
                (p || p === 0) && e.lift(h, p);
              });
            }),
          !0
        );
      },
    m1 = (t) => (e) => t(e),
    g1 =
      () =>
      ({ state: t, dispatch: e }) =>
        jc(t, e),
    y1 =
      (t, e) =>
      ({ editor: n, tr: r }) => {
        let { state: o } = n,
          i = o.doc.slice(t.from, t.to);
        r.deleteRange(t.from, t.to);
        let s = r.mapping.map(e);
        return (
          r.insert(s, i.content),
          r.setSelection(new T(r.doc.resolve(Math.max(s - 1, 0)))),
          !0
        );
      },
    b1 =
      () =>
      ({ tr: t, dispatch: e }) => {
        let { selection: n } = t,
          r = n.$anchor.node();
        if (r.content.size > 0) return !1;
        let o = t.selection.$anchor;
        for (let i = o.depth; i > 0; i -= 1)
          if (o.node(i).type === r.type) {
            if (e) {
              let l = o.before(i),
                a = o.after(i);
              t.delete(l, a).scrollIntoView();
            }
            return !0;
          }
        return !1;
      };
  function re(t, e) {
    if (typeof t == 'string') {
      if (!e.nodes[t])
        throw Error(`There is no node type named '${t}'. Maybe you forgot to add the extension?`);
      return e.nodes[t];
    }
    return t;
  }
  var w1 =
      (t) =>
      ({ tr: e, state: n, dispatch: r }) => {
        let o = re(t, n.schema),
          i = e.selection.$anchor;
        for (let s = i.depth; s > 0; s -= 1)
          if (i.node(s).type === o) {
            if (r) {
              let a = i.before(s),
                c = i.after(s);
              e.delete(a, c).scrollIntoView();
            }
            return !0;
          }
        return !1;
      },
    x1 =
      (t) =>
      ({ tr: e, dispatch: n }) => {
        let { from: r, to: o } = t;
        return (n && e.delete(r, o), !0);
      },
    k1 =
      () =>
      ({ state: t, dispatch: e }) =>
        ws(t, e),
    S1 =
      () =>
      ({ commands: t }) =>
        t.keyboardShortcut('Enter'),
    C1 =
      () =>
      ({ state: t, dispatch: e }) =>
        Wc(t, e);
  function Pd(t) {
    return Object.prototype.toString.call(t) === '[object RegExp]';
  }
  function zs(t, e, n = { strict: !0 }) {
    let r = Object.keys(e);
    return r.length
      ? r.every((o) => (n.strict ? e[o] === t[o] : Pd(e[o]) ? e[o].test(t[o]) : e[o] === t[o]))
      : !0;
  }
  function og(t, e, n = {}) {
    return t.find(
      (r) => r.type === e && zs(Object.fromEntries(Object.keys(n).map((o) => [o, r.attrs[o]])), n)
    );
  }
  function Jm(t, e, n = {}) {
    return !!og(t, e, n);
  }
  function _d(t, e, n) {
    var r;
    if (!t || !e) return;
    let o = t.parent.childAfter(t.parentOffset);
    if (
      ((!o.node || !o.node.marks.some((d) => d.type === e)) &&
        (o = t.parent.childBefore(t.parentOffset)),
      !o.node ||
        !o.node.marks.some((d) => d.type === e) ||
        ((n = n || ((r = o.node.marks[0]) == null ? void 0 : r.attrs)),
        !og([...o.node.marks], e, n)))
    )
      return;
    let s = o.index,
      l = t.start() + o.offset,
      a = s + 1,
      c = l + o.node.nodeSize;
    for (; s > 0 && Jm([...t.parent.child(s - 1).marks], e, n); )
      ((s -= 1), (l -= t.parent.child(s).nodeSize));
    for (; a < t.parent.childCount && Jm([...t.parent.child(a).marks], e, n); )
      ((c += t.parent.child(a).nodeSize), (a += 1));
    return { from: l, to: c };
  }
  function Qt(t, e) {
    if (typeof t == 'string') {
      if (!e.marks[t])
        throw Error(`There is no mark type named '${t}'. Maybe you forgot to add the extension?`);
      return e.marks[t];
    }
    return t;
  }
  var M1 =
      (t, e = {}) =>
      ({ tr: n, state: r, dispatch: o }) => {
        let i = Qt(t, r.schema),
          { doc: s, selection: l } = n,
          { $from: a, from: c, to: d } = l;
        if (o) {
          let u = _d(a, i, e);
          if (u && u.from <= c && u.to >= d) {
            let f = T.create(s, u.from, u.to);
            n.setSelection(f);
          }
        }
        return !0;
      },
    T1 = (t) => (e) => {
      let n = typeof t == 'function' ? t(e) : t;
      for (let r = 0; r < n.length; r += 1) if (n[r](e)) return !0;
      return !1;
    };
  function ig(t) {
    return t instanceof T;
  }
  function tr(t = 0, e = 0, n = 0) {
    return Math.min(Math.max(t, e), n);
  }
  function sg(t, e = null) {
    if (!e) return null;
    let n = D.atStart(t),
      r = D.atEnd(t);
    if (e === 'start' || e === !0) return n;
    if (e === 'end') return r;
    let o = n.from,
      i = r.to;
    return e === 'all'
      ? T.create(t, tr(0, o, i), tr(t.content.size, o, i))
      : T.create(t, tr(e, o, i), tr(e, o, i));
  }
  function v1() {
    return navigator.platform === 'Android' || /android/i.test(navigator.userAgent);
  }
  function Bd() {
    return (
      ['iPad Simulator', 'iPhone Simulator', 'iPod Simulator', 'iPad', 'iPhone', 'iPod'].includes(
        navigator.platform
      ) ||
      (navigator.userAgent.includes('Mac') && 'ontouchend' in document)
    );
  }
  var E1 =
      (t = null, e = {}) =>
      ({ editor: n, view: r, tr: o, dispatch: i }) => {
        e = { scrollIntoView: !0, ...e };
        let s = () => {
          ((Bd() || v1()) && r.dom.focus(),
            requestAnimationFrame(() => {
              n.isDestroyed || (r.focus(), e?.scrollIntoView && n.commands.scrollIntoView());
            }));
        };
        if ((r.hasFocus() && t === null) || t === !1) return !0;
        if (i && t === null && !ig(n.state.selection)) return (s(), !0);
        let l = sg(o.doc, t) || n.state.selection,
          a = n.state.selection.eq(l);
        return (
          i && (a || o.setSelection(l), a && o.storedMarks && o.setStoredMarks(o.storedMarks), s()),
          !0
        );
      },
    A1 = (t, e) => (n) => t.every((r, o) => e(r, { ...n, index: o })),
    N1 =
      (t, e) =>
      ({ tr: n, commands: r }) =>
        r.insertContentAt({ from: n.selection.from, to: n.selection.to }, t, e),
    lg = (t) => {
      let e = t.childNodes;
      for (let n = e.length - 1; n >= 0; n -= 1) {
        let r = e[n];
        r.nodeType === 3 && r.nodeValue && /^(\n\s\s|\n)$/.test(r.nodeValue)
          ? t.removeChild(r)
          : r.nodeType === 1 && lg(r);
      }
      return t;
    };
  function Ls(t) {
    if (typeof window > 'u')
      throw new Error(
        '[tiptap error]: there is no window object available, so this function cannot be used'
      );
    let e = `<body>${t}</body>`,
      n = new window.DOMParser().parseFromString(e, 'text/html').body;
    return lg(n);
  }
  function Jo(t, e, n) {
    if (t instanceof je || t instanceof w) return t;
    n = { slice: !0, parseOptions: {}, ...n };
    let r = typeof t == 'object' && t !== null,
      o = typeof t == 'string';
    if (r)
      try {
        if (Array.isArray(t) && t.length > 0) return w.fromArray(t.map((l) => e.nodeFromJSON(l)));
        let s = e.nodeFromJSON(t);
        return (n.errorOnInvalidContent && s.check(), s);
      } catch (i) {
        if (n.errorOnInvalidContent)
          throw new Error('[tiptap error]: Invalid JSON content', { cause: i });
        return (
          console.warn('[tiptap warn]: Invalid content.', 'Passed value:', t, 'Error:', i),
          Jo('', e, n)
        );
      }
    if (o) {
      if (n.errorOnInvalidContent) {
        let s = !1,
          l = '',
          a = new Er({
            topNode: e.spec.topNode,
            marks: e.spec.marks,
            nodes: e.spec.nodes.append({
              __tiptap__private__unknown__catch__all__node: {
                content: 'inline*',
                group: 'block',
                parseDOM: [
                  {
                    tag: '*',
                    getAttrs: (c) => ((s = !0), (l = typeof c == 'string' ? c : c.outerHTML), null),
                  },
                ],
              },
            }),
          });
        if (
          (n.slice
            ? St.fromSchema(a).parseSlice(Ls(t), n.parseOptions)
            : St.fromSchema(a).parse(Ls(t), n.parseOptions),
          n.errorOnInvalidContent && s)
        )
          throw new Error('[tiptap error]: Invalid HTML content', {
            cause: new Error(`Invalid element found: ${l}`),
          });
      }
      let i = St.fromSchema(e);
      return n.slice ? i.parseSlice(Ls(t), n.parseOptions).content : i.parse(Ls(t), n.parseOptions);
    }
    return Jo('', e, n);
  }
  function I1(t, e, n) {
    let r = t.steps.length - 1;
    if (r < e) return;
    let o = t.steps[r];
    if (!(o instanceof Ie || o instanceof ae)) return;
    let i = t.mapping.maps[r],
      s = 0;
    (i.forEach((l, a, c, d) => {
      s === 0 && (s = d);
    }),
      t.setSelection(D.near(t.doc.resolve(s), n)));
  }
  var O1 = (t) => !('type' in t),
    D1 =
      (t, e, n) =>
      ({ tr: r, dispatch: o, editor: i }) => {
        var s;
        if (o) {
          n = {
            parseOptions: i.options.parseOptions,
            updateSelection: !0,
            applyInputRules: !1,
            applyPasteRules: !1,
            ...n,
          };
          let l,
            a = (g) => {
              i.emit('contentError', {
                editor: i,
                error: g,
                disableCollaboration: () => {
                  'collaboration' in i.storage &&
                    typeof i.storage.collaboration == 'object' &&
                    i.storage.collaboration &&
                    (i.storage.collaboration.isDisabled = !0);
                },
              });
            },
            c = { preserveWhitespace: 'full', ...n.parseOptions };
          if (
            !n.errorOnInvalidContent &&
            !i.options.enableContentCheck &&
            i.options.emitContentError
          )
            try {
              Jo(e, i.schema, { parseOptions: c, errorOnInvalidContent: !0 });
            } catch (g) {
              a(g);
            }
          try {
            l = Jo(e, i.schema, {
              parseOptions: c,
              errorOnInvalidContent:
                (s = n.errorOnInvalidContent) != null ? s : i.options.enableContentCheck,
            });
          } catch (g) {
            return (a(g), !1);
          }
          let { from: d, to: u } =
              typeof t == 'number' ? { from: t, to: t } : { from: t.from, to: t.to },
            f = !0,
            h = !0;
          if (
            ((O1(l) ? l : [l]).forEach((g) => {
              (g.check(),
                (f = f ? g.isText && g.marks.length === 0 : !1),
                (h = h ? g.isBlock : !1));
            }),
            d === u && h)
          ) {
            let { parent: g } = r.doc.resolve(d);
            g.isTextblock && !g.type.spec.code && !g.childCount && ((d -= 1), (u += 1));
          }
          let m;
          if (f) {
            if (Array.isArray(e)) m = e.map((g) => g.text || '').join('');
            else if (e instanceof w) {
              let g = '';
              (e.forEach((y) => {
                y.text && (g += y.text);
              }),
                (m = g));
            } else typeof e == 'object' && e && e.text ? (m = e.text) : (m = e);
            r.insertText(m, d, u);
          } else {
            m = l;
            let g = r.doc.resolve(d),
              y = g.node(),
              b = g.parentOffset === 0,
              x = y.isText || y.isTextblock,
              M = y.content.size > 0;
            (b && x && M && (d = Math.max(0, d - 1)), r.replaceWith(d, u, m));
          }
          (n.updateSelection && I1(r, r.steps.length - 1, -1),
            n.applyInputRules && r.setMeta('applyInputRules', { from: d, text: m }),
            n.applyPasteRules && r.setMeta('applyPasteRules', { from: d, text: m }));
        }
        return !0;
      },
    R1 =
      () =>
      ({ state: t, dispatch: e }) =>
        Ep(t, e),
    L1 =
      () =>
      ({ state: t, dispatch: e }) =>
        Ap(t, e),
    P1 =
      () =>
      ({ state: t, dispatch: e }) =>
        _c(t, e),
    _1 =
      () =>
      ({ state: t, dispatch: e }) =>
        zc(t, e),
    B1 =
      () =>
      ({ state: t, dispatch: e, tr: n }) => {
        try {
          let r = jn(t.doc, t.selection.$from.pos, -1);
          return r == null ? !1 : (n.join(r, 2), e && e(n), !0);
        } catch {
          return !1;
        }
      },
    $1 =
      () =>
      ({ state: t, dispatch: e, tr: n }) => {
        try {
          let r = jn(t.doc, t.selection.$from.pos, 1);
          return r == null ? !1 : (n.join(r, 2), e && e(n), !0);
        } catch {
          return !1;
        }
      },
    z1 =
      () =>
      ({ state: t, dispatch: e }) =>
        Cp(t, e),
    U1 =
      () =>
      ({ state: t, dispatch: e }) =>
        Mp(t, e);
  function ag() {
    return typeof navigator < 'u' ? /Mac/.test(navigator.platform) : !1;
  }
  function H1(t) {
    let e = t.split(/-(?!$)/),
      n = e[e.length - 1];
    n === 'Space' && (n = ' ');
    let r, o, i, s;
    for (let l = 0; l < e.length - 1; l += 1) {
      let a = e[l];
      if (/^(cmd|meta|m)$/i.test(a)) s = !0;
      else if (/^a(lt)?$/i.test(a)) r = !0;
      else if (/^(c|ctrl|control)$/i.test(a)) o = !0;
      else if (/^s(hift)?$/i.test(a)) i = !0;
      else if (/^mod$/i.test(a)) Bd() || ag() ? (s = !0) : (o = !0);
      else throw new Error(`Unrecognized modifier name: ${a}`);
    }
    return (
      r && (n = `Alt-${n}`),
      o && (n = `Ctrl-${n}`),
      s && (n = `Meta-${n}`),
      i && (n = `Shift-${n}`),
      n
    );
  }
  var F1 =
    (t) =>
    ({ editor: e, view: n, tr: r, dispatch: o }) => {
      let i = H1(t).split(/-(?!$)/),
        s = i.find((c) => !['Alt', 'Ctrl', 'Meta', 'Shift'].includes(c)),
        l = new KeyboardEvent('keydown', {
          key: s === 'Space' ? ' ' : s,
          altKey: i.includes('Alt'),
          ctrlKey: i.includes('Ctrl'),
          metaKey: i.includes('Meta'),
          shiftKey: i.includes('Shift'),
          bubbles: !0,
          cancelable: !0,
        }),
        a = e.captureTransaction(() => {
          n.someProp('handleKeyDown', (c) => c(n, l));
        });
      return (
        a?.steps.forEach((c) => {
          let d = c.map(r.mapping);
          d && o && r.maybeStep(d);
        }),
        !0
      );
    };
  function Tt(t, e, n = {}) {
    let { from: r, to: o, empty: i } = t.selection,
      s = e ? re(e, t.schema) : null,
      l = [];
    t.doc.nodesBetween(r, o, (u, f) => {
      if (u.isText) return;
      let h = Math.max(r, f),
        p = Math.min(o, f + u.nodeSize);
      l.push({ node: u, from: h, to: p });
    });
    let a = o - r,
      c = l
        .filter((u) => (s ? s.name === u.node.type.name : !0))
        .filter((u) => zs(u.node.attrs, n, { strict: !1 }));
    return i ? !!c.length : c.reduce((u, f) => u + f.to - f.from, 0) >= a;
  }
  var V1 =
      (t, e = {}) =>
      ({ state: n, dispatch: r }) => {
        let o = re(t, n.schema);
        return Tt(n, o, e) ? Np(n, r) : !1;
      },
    W1 =
      () =>
      ({ state: t, dispatch: e }) =>
        Kc(t, e),
    j1 =
      (t) =>
      ({ state: e, dispatch: n }) => {
        let r = re(t, e.schema);
        return Pp(r)(e, n);
      },
    K1 =
      () =>
      ({ state: t, dispatch: e }) =>
        Fc(t, e);
  function Vs(t, e) {
    return e.nodes[t] ? 'node' : e.marks[t] ? 'mark' : null;
  }
  function Gm(t, e) {
    let n = typeof e == 'string' ? [e] : e;
    return Object.keys(t).reduce((r, o) => (n.includes(o) || (r[o] = t[o]), r), {});
  }
  var q1 =
      (t, e) =>
      ({ tr: n, state: r, dispatch: o }) => {
        let i = null,
          s = null,
          l = Vs(typeof t == 'string' ? t : t.name, r.schema);
        if (!l) return !1;
        (l === 'node' && (i = re(t, r.schema)), l === 'mark' && (s = Qt(t, r.schema)));
        let a = !1;
        return (
          n.selection.ranges.forEach((c) => {
            r.doc.nodesBetween(c.$from.pos, c.$to.pos, (d, u) => {
              (i && i === d.type && ((a = !0), o && n.setNodeMarkup(u, void 0, Gm(d.attrs, e))),
                s &&
                  d.marks.length &&
                  d.marks.forEach((f) => {
                    s === f.type &&
                      ((a = !0), o && n.addMark(u, u + d.nodeSize, s.create(Gm(f.attrs, e))));
                  }));
            });
          }),
          a
        );
      },
    Y1 =
      () =>
      ({ tr: t, dispatch: e }) => (e && t.scrollIntoView(), !0),
    J1 =
      () =>
      ({ tr: t, dispatch: e }) => {
        if (e) {
          let n = new Se(t.doc);
          t.setSelection(n);
        }
        return !0;
      },
    G1 =
      () =>
      ({ state: t, dispatch: e }) =>
        Bc(t, e),
    X1 =
      () =>
      ({ state: t, dispatch: e }) =>
        Uc(t, e),
    Q1 =
      () =>
      ({ state: t, dispatch: e }) =>
        Ip(t, e),
    Z1 =
      () =>
      ({ state: t, dispatch: e }) =>
        Yc(t, e),
    eC =
      () =>
      ({ state: t, dispatch: e }) =>
        qc(t, e);
  function Dd(t, e, n = {}, r = {}) {
    return Jo(t, e, { slice: !1, parseOptions: n, errorOnInvalidContent: r.errorOnInvalidContent });
  }
  var tC =
    (t, { errorOnInvalidContent: e, emitUpdate: n = !0, parseOptions: r = {} } = {}) =>
    ({ editor: o, tr: i, dispatch: s, commands: l }) => {
      let { doc: a } = i;
      if (r.preserveWhitespace !== 'full') {
        let c = Dd(t, o.schema, r, { errorOnInvalidContent: e ?? o.options.enableContentCheck });
        return (s && i.replaceWith(0, a.content.size, c).setMeta('preventUpdate', !n), !0);
      }
      return (
        s && i.setMeta('preventUpdate', !n),
        l.insertContentAt({ from: 0, to: a.content.size }, t, {
          parseOptions: r,
          errorOnInvalidContent: e ?? o.options.enableContentCheck,
        })
      );
    };
  function cg(t, e) {
    let n = Qt(e, t.schema),
      { from: r, to: o, empty: i } = t.selection,
      s = [];
    i
      ? (t.storedMarks && s.push(...t.storedMarks), s.push(...t.selection.$head.marks()))
      : t.doc.nodesBetween(r, o, (a) => {
          s.push(...a.marks);
        });
    let l = s.find((a) => a.type.name === n.name);
    return l ? { ...l.attrs } : {};
  }
  function $d(t, e) {
    let n = new mn(t);
    return (
      e.forEach((r) => {
        r.steps.forEach((o) => {
          n.step(o);
        });
      }),
      n
    );
  }
  function nC(t) {
    for (let e = 0; e < t.edgeCount; e += 1) {
      let { type: n } = t.edge(e);
      if (n.isTextblock && !n.hasRequiredAttrs()) return n;
    }
    return null;
  }
  function dg(t, e, n) {
    let r = [];
    return (
      t.nodesBetween(e.from, e.to, (o, i) => {
        n(o) && r.push({ node: o, pos: i });
      }),
      r
    );
  }
  function zd(t, e) {
    for (let n = t.depth; n > 0; n -= 1) {
      let r = t.node(n);
      if (e(r)) return { pos: n > 0 ? t.before(n) : 0, start: t.start(n), depth: n, node: r };
    }
  }
  function Ws(t) {
    return (e) => zd(e.$from, t);
  }
  function R(t, e, n) {
    return t.config[e] === void 0 && t.parent
      ? R(t.parent, e, n)
      : typeof t.config[e] == 'function'
        ? t.config[e].bind({ ...n, parent: t.parent ? R(t.parent, e, n) : null })
        : t.config[e];
  }
  function Ud(t) {
    return t
      .map((e) => {
        let n = { name: e.name, options: e.options, storage: e.storage },
          r = R(e, 'addExtensions', n);
        return r ? [e, ...Ud(r())] : e;
      })
      .flat(10);
  }
  function Hd(t, e) {
    let n = Vt.fromSchema(e).serializeFragment(t),
      o = document.implementation.createHTMLDocument().createElement('div');
    return (o.appendChild(n), o.innerHTML);
  }
  function ug(t) {
    return typeof t == 'function';
  }
  function q(t, e = void 0, ...n) {
    return ug(t) ? (e ? t.bind(e)(...n) : t(...n)) : t;
  }
  function rC(t = {}) {
    return Object.keys(t).length === 0 && t.constructor === Object;
  }
  function Fr(t) {
    let e = t.filter((o) => o.type === 'extension'),
      n = t.filter((o) => o.type === 'node'),
      r = t.filter((o) => o.type === 'mark');
    return { baseExtensions: e, nodeExtensions: n, markExtensions: r };
  }
  function fg(t) {
    let e = [],
      { nodeExtensions: n, markExtensions: r } = Fr(t),
      o = [...n, ...r],
      i = {
        default: null,
        validate: void 0,
        rendered: !0,
        renderHTML: null,
        parseHTML: null,
        keepOnSplit: !0,
        isRequired: !1,
      };
    return (
      t.forEach((s) => {
        let l = { name: s.name, options: s.options, storage: s.storage, extensions: o },
          a = R(s, 'addGlobalAttributes', l);
        if (!a) return;
        a().forEach((d) => {
          d.types.forEach((u) => {
            Object.entries(d.attributes).forEach(([f, h]) => {
              e.push({ type: u, name: f, attribute: { ...i, ...h } });
            });
          });
        });
      }),
      o.forEach((s) => {
        let l = { name: s.name, options: s.options, storage: s.storage },
          a = R(s, 'addAttributes', l);
        if (!a) return;
        let c = a();
        Object.entries(c).forEach(([d, u]) => {
          let f = { ...i, ...u };
          (typeof f?.default == 'function' && (f.default = f.default()),
            f?.isRequired && f?.default === void 0 && delete f.default,
            e.push({ type: s.name, name: d, attribute: f }));
        });
      }),
      e
    );
  }
  function L(...t) {
    return t
      .filter((e) => !!e)
      .reduce((e, n) => {
        let r = { ...e };
        return (
          Object.entries(n).forEach(([o, i]) => {
            if (!r[o]) {
              r[o] = i;
              return;
            }
            if (o === 'class') {
              let l = i ? String(i).split(' ') : [],
                a = r[o] ? r[o].split(' ') : [],
                c = l.filter((d) => !a.includes(d));
              r[o] = [...a, ...c].join(' ');
            } else if (o === 'style') {
              let l = i
                  ? i
                      .split(';')
                      .map((d) => d.trim())
                      .filter(Boolean)
                  : [],
                a = r[o]
                  ? r[o]
                      .split(';')
                      .map((d) => d.trim())
                      .filter(Boolean)
                  : [],
                c = new Map();
              (a.forEach((d) => {
                let [u, f] = d.split(':').map((h) => h.trim());
                c.set(u, f);
              }),
                l.forEach((d) => {
                  let [u, f] = d.split(':').map((h) => h.trim());
                  c.set(u, f);
                }),
                (r[o] = Array.from(c.entries())
                  .map(([d, u]) => `${d}: ${u}`)
                  .join('; ')));
            } else r[o] = i;
          }),
          r
        );
      }, {});
  }
  function Us(t, e) {
    return e
      .filter((n) => n.type === t.type.name)
      .filter((n) => n.attribute.rendered)
      .map((n) =>
        n.attribute.renderHTML
          ? n.attribute.renderHTML(t.attrs) || {}
          : { [n.name]: t.attrs[n.name] }
      )
      .reduce((n, r) => L(n, r), {});
  }
  function oC(t) {
    return typeof t != 'string'
      ? t
      : t.match(/^[+-]?(?:\d*\.)?\d+$/)
        ? Number(t)
        : t === 'true'
          ? !0
          : t === 'false'
            ? !1
            : t;
  }
  function Xm(t, e) {
    return 'style' in t
      ? t
      : {
          ...t,
          getAttrs: (n) => {
            let r = t.getAttrs ? t.getAttrs(n) : t.attrs;
            if (r === !1) return !1;
            let o = e.reduce((i, s) => {
              let l = s.attribute.parseHTML ? s.attribute.parseHTML(n) : oC(n.getAttribute(s.name));
              return l == null ? i : { ...i, [s.name]: l };
            }, {});
            return { ...r, ...o };
          },
        };
  }
  function Qm(t) {
    return Object.fromEntries(
      Object.entries(t).filter(([e, n]) => (e === 'attrs' && rC(n) ? !1 : n != null))
    );
  }
  function Zm(t) {
    var e, n;
    let r = {};
    return (
      !((e = t?.attribute) != null && e.isRequired) &&
        'default' in (t?.attribute || {}) &&
        (r.default = t.attribute.default),
      ((n = t?.attribute) == null ? void 0 : n.validate) !== void 0 &&
        (r.validate = t.attribute.validate),
      [t.name, r]
    );
  }
  function iC(t, e) {
    var n;
    let r = fg(t),
      { nodeExtensions: o, markExtensions: i } = Fr(t),
      s = (n = o.find((c) => R(c, 'topNode'))) == null ? void 0 : n.name,
      l = Object.fromEntries(
        o.map((c) => {
          let d = r.filter((y) => y.type === c.name),
            u = { name: c.name, options: c.options, storage: c.storage, editor: e },
            f = t.reduce((y, b) => {
              let x = R(b, 'extendNodeSchema', u);
              return { ...y, ...(x ? x(c) : {}) };
            }, {}),
            h = Qm({
              ...f,
              content: q(R(c, 'content', u)),
              marks: q(R(c, 'marks', u)),
              group: q(R(c, 'group', u)),
              inline: q(R(c, 'inline', u)),
              atom: q(R(c, 'atom', u)),
              selectable: q(R(c, 'selectable', u)),
              draggable: q(R(c, 'draggable', u)),
              code: q(R(c, 'code', u)),
              whitespace: q(R(c, 'whitespace', u)),
              linebreakReplacement: q(R(c, 'linebreakReplacement', u)),
              defining: q(R(c, 'defining', u)),
              isolating: q(R(c, 'isolating', u)),
              attrs: Object.fromEntries(d.map(Zm)),
            }),
            p = q(R(c, 'parseHTML', u));
          p && (h.parseDOM = p.map((y) => Xm(y, d)));
          let m = R(c, 'renderHTML', u);
          m && (h.toDOM = (y) => m({ node: y, HTMLAttributes: Us(y, d) }));
          let g = R(c, 'renderText', u);
          return (g && (h.toText = g), [c.name, h]);
        })
      ),
      a = Object.fromEntries(
        i.map((c) => {
          let d = r.filter((g) => g.type === c.name),
            u = { name: c.name, options: c.options, storage: c.storage, editor: e },
            f = t.reduce((g, y) => {
              let b = R(y, 'extendMarkSchema', u);
              return { ...g, ...(b ? b(c) : {}) };
            }, {}),
            h = Qm({
              ...f,
              inclusive: q(R(c, 'inclusive', u)),
              excludes: q(R(c, 'excludes', u)),
              group: q(R(c, 'group', u)),
              spanning: q(R(c, 'spanning', u)),
              code: q(R(c, 'code', u)),
              attrs: Object.fromEntries(d.map(Zm)),
            }),
            p = q(R(c, 'parseHTML', u));
          p && (h.parseDOM = p.map((g) => Xm(g, d)));
          let m = R(c, 'renderHTML', u);
          return (m && (h.toDOM = (g) => m({ mark: g, HTMLAttributes: Us(g, d) })), [c.name, h]);
        })
      );
    return new Er({ topNode: s, nodes: l, marks: a });
  }
  function sC(t) {
    let e = t.filter((n, r) => t.indexOf(n) !== r);
    return Array.from(new Set(e));
  }
  function Fd(t) {
    return t.sort((n, r) => {
      let o = R(n, 'priority') || 100,
        i = R(r, 'priority') || 100;
      return o > i ? -1 : o < i ? 1 : 0;
    });
  }
  function hg(t) {
    let e = Fd(Ud(t)),
      n = sC(e.map((r) => r.name));
    return (
      n.length &&
        console.warn(
          `[tiptap warn]: Duplicate extension names found: [${n.map((r) => `'${r}'`).join(', ')}]. This can lead to issues.`
        ),
      e
    );
  }
  function pg(t, e, n) {
    let { from: r, to: o } = e,
      {
        blockSeparator: i = `

`,
        textSerializers: s = {},
      } = n || {},
      l = '';
    return (
      t.nodesBetween(r, o, (a, c, d, u) => {
        var f;
        a.isBlock && c > r && (l += i);
        let h = s?.[a.type.name];
        if (h) return (d && (l += h({ node: a, pos: c, parent: d, index: u, range: e })), !1);
        a.isText && (l += (f = a?.text) == null ? void 0 : f.slice(Math.max(r, c) - c, o - c));
      }),
      l
    );
  }
  function lC(t, e) {
    let n = { from: 0, to: t.content.size };
    return pg(t, n, e);
  }
  function mg(t) {
    return Object.fromEntries(
      Object.entries(t.nodes)
        .filter(([, e]) => e.spec.toText)
        .map(([e, n]) => [e, n.spec.toText])
    );
  }
  function aC(t, e) {
    let n = re(e, t.schema),
      { from: r, to: o } = t.selection,
      i = [];
    t.doc.nodesBetween(r, o, (l) => {
      i.push(l);
    });
    let s = i.reverse().find((l) => l.type.name === n.name);
    return s ? { ...s.attrs } : {};
  }
  function Vd(t, e) {
    let n = Vs(typeof e == 'string' ? e : e.name, t.schema);
    return n === 'node' ? aC(t, e) : n === 'mark' ? cg(t, e) : {};
  }
  function cC(t, e = JSON.stringify) {
    let n = {};
    return t.filter((r) => {
      let o = e(r);
      return Object.prototype.hasOwnProperty.call(n, o) ? !1 : (n[o] = !0);
    });
  }
  function dC(t) {
    let e = cC(t);
    return e.length === 1
      ? e
      : e.filter(
          (n, r) =>
            !e
              .filter((i, s) => s !== r)
              .some(
                (i) =>
                  n.oldRange.from >= i.oldRange.from &&
                  n.oldRange.to <= i.oldRange.to &&
                  n.newRange.from >= i.newRange.from &&
                  n.newRange.to <= i.newRange.to
              )
        );
  }
  function Wd(t) {
    let { mapping: e, steps: n } = t,
      r = [];
    return (
      e.maps.forEach((o, i) => {
        let s = [];
        if (o.ranges.length)
          o.forEach((l, a) => {
            s.push({ from: l, to: a });
          });
        else {
          let { from: l, to: a } = n[i];
          if (l === void 0 || a === void 0) return;
          s.push({ from: l, to: a });
        }
        s.forEach(({ from: l, to: a }) => {
          let c = e.slice(i).map(l, -1),
            d = e.slice(i).map(a),
            u = e.invert().map(c, -1),
            f = e.invert().map(d);
          r.push({ oldRange: { from: u, to: f }, newRange: { from: c, to: d } });
        });
      }),
      dC(r)
    );
  }
  function js(t, e, n) {
    let r = [];
    return (
      t === e
        ? n
            .resolve(t)
            .marks()
            .forEach((o) => {
              let i = n.resolve(t),
                s = _d(i, o.type);
              s && r.push({ mark: o, ...s });
            })
        : n.nodesBetween(t, e, (o, i) => {
            !o ||
              o?.nodeSize === void 0 ||
              r.push(...o.marks.map((s) => ({ from: i, to: i + o.nodeSize, mark: s })));
          }),
      r
    );
  }
  var gg = (t, e, n, r = 20) => {
    let o = t.doc.resolve(n),
      i = r,
      s = null;
    for (; i > 0 && s === null; ) {
      let l = o.node(i);
      l?.type.name === e ? (s = l) : (i -= 1);
    }
    return [s, i];
  };
  function Nd(t, e) {
    return e.nodes[t] || e.marks[t] || null;
  }
  function $s(t, e, n) {
    return Object.fromEntries(
      Object.entries(n).filter(([r]) => {
        let o = t.find((i) => i.type === e && i.name === r);
        return o ? o.attribute.keepOnSplit : !1;
      })
    );
  }
  var uC = (t, e = 500) => {
    let n = '',
      r = t.parentOffset;
    return (
      t.parent.nodesBetween(Math.max(0, r - e), r, (o, i, s, l) => {
        var a, c;
        let d =
          ((c = (a = o.type.spec).toText) == null
            ? void 0
            : c.call(a, { node: o, pos: i, parent: s, index: l })) ||
          o.textContent ||
          '%leaf%';
        n += o.isAtom && !o.isText ? d : d.slice(0, Math.max(0, r - i));
      }),
      n
    );
  };
  function Rd(t, e, n = {}) {
    let { empty: r, ranges: o } = t.selection,
      i = e ? Qt(e, t.schema) : null;
    if (r)
      return !!(t.storedMarks || t.selection.$from.marks())
        .filter((u) => (i ? i.name === u.type.name : !0))
        .find((u) => zs(u.attrs, n, { strict: !1 }));
    let s = 0,
      l = [];
    if (
      (o.forEach(({ $from: u, $to: f }) => {
        let h = u.pos,
          p = f.pos;
        t.doc.nodesBetween(h, p, (m, g) => {
          if (!m.isText && !m.marks.length) return;
          let y = Math.max(h, g),
            b = Math.min(p, g + m.nodeSize),
            x = b - y;
          ((s += x), l.push(...m.marks.map((M) => ({ mark: M, from: y, to: b }))));
        });
      }),
      s === 0)
    )
      return !1;
    let a = l
        .filter((u) => (i ? i.name === u.mark.type.name : !0))
        .filter((u) => zs(u.mark.attrs, n, { strict: !1 }))
        .reduce((u, f) => u + f.to - f.from, 0),
      c = l
        .filter((u) => (i ? u.mark.type !== i && u.mark.type.excludes(i) : !0))
        .reduce((u, f) => u + f.to - f.from, 0);
    return (a > 0 ? a + c : a) >= s;
  }
  function fC(t, e, n = {}) {
    if (!e) return Tt(t, null, n) || Rd(t, null, n);
    let r = Vs(e, t.schema);
    return r === 'node' ? Tt(t, e, n) : r === 'mark' ? Rd(t, e, n) : !1;
  }
  var yg = (t, e) => {
      let { $from: n, $to: r, $anchor: o } = t.selection;
      if (e) {
        let i = Ws((l) => l.type.name === e)(t.selection);
        if (!i) return !1;
        let s = t.doc.resolve(i.pos + 1);
        return o.pos + 1 === s.end();
      }
      return !(r.parentOffset < r.parent.nodeSize - 2 || n.pos !== r.pos);
    },
    bg = (t) => {
      let { $from: e, $to: n } = t.selection;
      return !(e.parentOffset > 0 || e.pos !== n.pos);
    };
  function eg(t, e) {
    return Array.isArray(e) ? e.some((n) => (typeof n == 'string' ? n : n.name) === t.name) : e;
  }
  function tg(t, e) {
    let { nodeExtensions: n } = Fr(e),
      r = n.find((s) => s.name === t);
    if (!r) return !1;
    let o = { name: r.name, options: r.options, storage: r.storage },
      i = q(R(r, 'group', o));
    return typeof i != 'string' ? !1 : i.split(' ').includes('list');
  }
  function Go(t, { checkChildren: e = !0, ignoreWhitespace: n = !1 } = {}) {
    var r;
    if (n) {
      if (t.type.name === 'hardBreak') return !0;
      if (t.isText) return /^\s*$/m.test((r = t.text) != null ? r : '');
    }
    if (t.isText) return !t.text;
    if (t.isAtom || t.isLeaf) return !1;
    if (t.content.childCount === 0) return !0;
    if (e) {
      let o = !0;
      return (
        t.content.forEach((i) => {
          o !== !1 && (Go(i, { ignoreWhitespace: n, checkChildren: e }) || (o = !1));
        }),
        o
      );
    }
    return !1;
  }
  function Ks(t) {
    return t instanceof N;
  }
  var qs = class wg {
    constructor(e) {
      this.position = e;
    }
    static fromJSON(e) {
      return new wg(e.position);
    }
    toJSON() {
      return { position: this.position };
    }
  };
  function jd(t, e) {
    let n = e.mapping.mapResult(t.position);
    return { position: new qs(n.pos), mapResult: n };
  }
  function hC(t) {
    return new qs(t);
  }
  function pC(t, e, n) {
    var r;
    let { selection: o } = e,
      i = null;
    if ((ig(o) && (i = o.$cursor), i)) {
      let l = (r = t.storedMarks) != null ? r : i.marks();
      return (
        i.parent.type.allowsMarkType(n) && (!!n.isInSet(l) || !l.some((c) => c.type.excludes(n)))
      );
    }
    let { ranges: s } = o;
    return s.some(({ $from: l, $to: a }) => {
      let c = l.depth === 0 ? t.doc.inlineContent && t.doc.type.allowsMarkType(n) : !1;
      return (
        t.doc.nodesBetween(l.pos, a.pos, (d, u, f) => {
          if (c) return !1;
          if (d.isInline) {
            let h = !f || f.type.allowsMarkType(n),
              p = !!n.isInSet(d.marks) || !d.marks.some((m) => m.type.excludes(n));
            c = h && p;
          }
          return !c;
        }),
        c
      );
    });
  }
  var mC =
      (t, e = {}) =>
      ({ tr: n, state: r, dispatch: o }) => {
        let { selection: i } = n,
          { empty: s, ranges: l } = i,
          a = Qt(t, r.schema);
        if (o)
          if (s) {
            let c = cg(r, a);
            n.addStoredMark(a.create({ ...c, ...e }));
          } else
            l.forEach((c) => {
              let d = c.$from.pos,
                u = c.$to.pos;
              r.doc.nodesBetween(d, u, (f, h) => {
                let p = Math.max(h, d),
                  m = Math.min(h + f.nodeSize, u);
                f.marks.find((y) => y.type === a)
                  ? f.marks.forEach((y) => {
                      a === y.type && n.addMark(p, m, a.create({ ...y.attrs, ...e }));
                    })
                  : n.addMark(p, m, a.create(e));
              });
            });
        return pC(r, n, a);
      },
    gC =
      (t, e) =>
      ({ tr: n }) => (n.setMeta(t, e), !0),
    yC =
      (t, e = {}) =>
      ({ state: n, dispatch: r, chain: o }) => {
        let i = re(t, n.schema),
          s;
        return (
          n.selection.$anchor.sameParent(n.selection.$head) &&
            (s = n.selection.$anchor.parent.attrs),
          i.isTextblock
            ? o()
                .command(({ commands: l }) => (Jc(i, { ...s, ...e })(n) ? !0 : l.clearNodes()))
                .command(({ state: l }) => Jc(i, { ...s, ...e })(l, r))
                .run()
            : (console.warn('[tiptap warn]: Currently "setNode()" only supports text block nodes.'),
              !1)
        );
      },
    bC =
      (t) =>
      ({ tr: e, dispatch: n }) => {
        if (n) {
          let { doc: r } = e,
            o = tr(t, 0, r.content.size),
            i = N.create(r, o);
          e.setSelection(i);
        }
        return !0;
      },
    wC =
      (t, e) =>
      ({ tr: n, state: r, dispatch: o }) => {
        let { selection: i } = r,
          s,
          l;
        return (
          typeof e == 'number'
            ? ((s = e), (l = e))
            : e && 'from' in e && 'to' in e
              ? ((s = e.from), (l = e.to))
              : ((s = i.from), (l = i.to)),
          o &&
            n.doc.nodesBetween(s, l, (a, c) => {
              a.isText || n.setNodeMarkup(c, void 0, { ...a.attrs, dir: t });
            }),
          !0
        );
      },
    xC =
      (t) =>
      ({ tr: e, dispatch: n }) => {
        if (n) {
          let { doc: r } = e,
            { from: o, to: i } = typeof t == 'number' ? { from: t, to: t } : t,
            s = T.atStart(r).from,
            l = T.atEnd(r).to,
            a = tr(o, s, l),
            c = tr(i, s, l),
            d = T.create(r, a, c);
          e.setSelection(d);
        }
        return !0;
      },
    kC =
      (t) =>
      ({ state: e, dispatch: n }) => {
        let r = re(t, e.schema);
        return _p(r)(e, n);
      };
  function ng(t, e) {
    let n = t.storedMarks || (t.selection.$to.parentOffset && t.selection.$from.marks());
    if (n) {
      let r = n.filter((o) => e?.includes(o.type.name));
      t.tr.ensureMarks(r);
    }
  }
  var SC =
      ({ keepMarks: t = !0 } = {}) =>
      ({ tr: e, state: n, dispatch: r, editor: o }) => {
        let { selection: i, doc: s } = e,
          { $from: l, $to: a } = i,
          c = o.extensionManager.attributes,
          d = $s(c, l.node().type.name, l.node().attrs);
        if (i instanceof N && i.node.isBlock)
          return !l.parentOffset || !et(s, l.pos)
            ? !1
            : (r &&
                (t && ng(n, o.extensionManager.splittableMarks), e.split(l.pos).scrollIntoView()),
              !0);
        if (!l.parent.isBlock) return !1;
        let u = a.parentOffset === a.parent.content.size,
          f = l.depth === 0 ? void 0 : nC(l.node(-1).contentMatchAt(l.indexAfter(-1))),
          h = u && f ? [{ type: f, attrs: d }] : void 0,
          p = et(e.doc, e.mapping.map(l.pos), 1, h);
        if (
          (!h &&
            !p &&
            et(e.doc, e.mapping.map(l.pos), 1, f ? [{ type: f }] : void 0) &&
            ((p = !0), (h = f ? [{ type: f, attrs: d }] : void 0)),
          r)
        ) {
          if (
            p &&
            (i instanceof T && e.deleteSelection(),
            e.split(e.mapping.map(l.pos), 1, h),
            f && !u && !l.parentOffset && l.parent.type !== f)
          ) {
            let m = e.mapping.map(l.before()),
              g = e.doc.resolve(m);
            l.node(-1).canReplaceWith(g.index(), g.index() + 1, f) &&
              e.setNodeMarkup(e.mapping.map(l.before()), f);
          }
          (t && ng(n, o.extensionManager.splittableMarks), e.scrollIntoView());
        }
        return p;
      },
    CC =
      (t, e = {}) =>
      ({ tr: n, state: r, dispatch: o, editor: i }) => {
        var s;
        let l = re(t, r.schema),
          { $from: a, $to: c } = r.selection,
          d = r.selection.node;
        if ((d && d.isBlock) || a.depth < 2 || !a.sameParent(c)) return !1;
        let u = a.node(-1);
        if (u.type !== l) return !1;
        let f = i.extensionManager.attributes;
        if (a.parent.content.size === 0 && a.node(-1).childCount === a.indexAfter(-1)) {
          if (a.depth === 2 || a.node(-3).type !== l || a.index(-2) !== a.node(-2).childCount - 1)
            return !1;
          if (o) {
            let y = w.empty,
              b = a.index(-1) ? 1 : a.index(-2) ? 2 : 3;
            for (let P = a.depth - b; P >= a.depth - 3; P -= 1) y = w.from(a.node(P).copy(y));
            let x =
                a.indexAfter(-1) < a.node(-2).childCount
                  ? 1
                  : a.indexAfter(-2) < a.node(-3).childCount
                    ? 2
                    : 3,
              M = { ...$s(f, a.node().type.name, a.node().attrs), ...e },
              S =
                ((s = l.contentMatch.defaultType) == null ? void 0 : s.createAndFill(M)) || void 0;
            y = y.append(w.from(l.createAndFill(null, S) || void 0));
            let O = a.before(a.depth - (b - 1));
            n.replace(O, a.after(-x), new C(y, 4 - b, 0));
            let v = -1;
            (n.doc.nodesBetween(O, n.doc.content.size, (P, _) => {
              if (v > -1) return !1;
              P.isTextblock && P.content.size === 0 && (v = _ + 1);
            }),
              v > -1 && n.setSelection(T.near(n.doc.resolve(v))),
              n.scrollIntoView());
          }
          return !0;
        }
        let h = c.pos === a.end() ? u.contentMatchAt(0).defaultType : null,
          p = { ...$s(f, u.type.name, u.attrs), ...e },
          m = { ...$s(f, a.node().type.name, a.node().attrs), ...e };
        n.delete(a.pos, c.pos);
        let g = h
          ? [
              { type: l, attrs: p },
              { type: h, attrs: m },
            ]
          : [{ type: l, attrs: p }];
        if (!et(n.doc, a.pos, 2)) return !1;
        if (o) {
          let { selection: y, storedMarks: b } = r,
            { splittableMarks: x } = i.extensionManager,
            M = b || (y.$to.parentOffset && y.$from.marks());
          if ((n.split(a.pos, 2, g).scrollIntoView(), !M || !o)) return !0;
          let S = M.filter((O) => x.includes(O.type.name));
          n.ensureMarks(S);
        }
        return !0;
      },
    Id = (t, e) => {
      let n = Ws((s) => s.type === e)(t.selection);
      if (!n) return !0;
      let r = t.doc.resolve(Math.max(0, n.pos - 1)).before(n.depth);
      if (r === void 0) return !0;
      let o = t.doc.nodeAt(r);
      return (n.node.type === o?.type && ot(t.doc, n.pos) && t.join(n.pos), !0);
    },
    Od = (t, e) => {
      let n = Ws((s) => s.type === e)(t.selection);
      if (!n) return !0;
      let r = t.doc.resolve(n.start).after(n.depth);
      if (r === void 0) return !0;
      let o = t.doc.nodeAt(r);
      return (n.node.type === o?.type && ot(t.doc, r) && t.join(r), !0);
    },
    MC =
      (t, e, n, r = {}) =>
      ({ editor: o, tr: i, state: s, dispatch: l, chain: a, commands: c, can: d }) => {
        let { extensions: u, splittableMarks: f } = o.extensionManager,
          h = re(t, s.schema),
          p = re(e, s.schema),
          { selection: m, storedMarks: g } = s,
          { $from: y, $to: b } = m,
          x = y.blockRange(b),
          M = g || (m.$to.parentOffset && m.$from.marks());
        if (!x) return !1;
        let S = Ws((O) => tg(O.type.name, u))(m);
        if (x.depth >= 1 && S && x.depth - S.depth <= 1) {
          if (S.node.type === h) return c.liftListItem(p);
          if (tg(S.node.type.name, u) && h.validContent(S.node.content) && l)
            return a()
              .command(() => (i.setNodeMarkup(S.pos, h), !0))
              .command(() => Id(i, h))
              .command(() => Od(i, h))
              .run();
        }
        return !n || !M || !l
          ? a()
              .command(() => (d().wrapInList(h, r) ? !0 : c.clearNodes()))
              .wrapInList(h, r)
              .command(() => Id(i, h))
              .command(() => Od(i, h))
              .run()
          : a()
              .command(() => {
                let O = d().wrapInList(h, r),
                  v = M.filter((P) => f.includes(P.type.name));
                return (i.ensureMarks(v), O ? !0 : c.clearNodes());
              })
              .wrapInList(h, r)
              .command(() => Id(i, h))
              .command(() => Od(i, h))
              .run();
      },
    TC =
      (t, e = {}, n = {}) =>
      ({ state: r, commands: o }) => {
        let { extendEmptyMarkRange: i = !1 } = n,
          s = Qt(t, r.schema);
        return Rd(r, s, e) ? o.unsetMark(s, { extendEmptyMarkRange: i }) : o.setMark(s, e);
      },
    vC =
      (t, e, n = {}) =>
      ({ state: r, commands: o }) => {
        let i = re(t, r.schema),
          s = re(e, r.schema),
          l = Tt(r, i, n),
          a;
        return (
          r.selection.$anchor.sameParent(r.selection.$head) &&
            (a = r.selection.$anchor.parent.attrs),
          l ? o.setNode(s, a) : o.setNode(i, { ...a, ...n })
        );
      },
    EC =
      (t, e = {}) =>
      ({ state: n, commands: r }) => {
        let o = re(t, n.schema);
        return Tt(n, o, e) ? r.lift(o) : r.wrapIn(o, e);
      },
    AC =
      () =>
      ({ state: t, dispatch: e }) => {
        let n = t.plugins;
        for (let r = 0; r < n.length; r += 1) {
          let o = n[r],
            i;
          if (o.spec.isInputRules && (i = o.getState(t))) {
            if (e) {
              let s = t.tr,
                l = i.transform;
              for (let a = l.steps.length - 1; a >= 0; a -= 1) s.step(l.steps[a].invert(l.docs[a]));
              if (i.text) {
                let a = s.doc.resolve(i.from).marks();
                s.replaceWith(i.from, i.to, t.schema.text(i.text, a));
              } else s.delete(i.from, i.to);
            }
            return !0;
          }
        }
        return !1;
      },
    NC =
      () =>
      ({ tr: t, dispatch: e }) => {
        let { selection: n } = t,
          { empty: r, ranges: o } = n;
        return (
          r ||
            (e &&
              o.forEach((i) => {
                t.removeMark(i.$from.pos, i.$to.pos);
              })),
          !0
        );
      },
    IC =
      (t, e = {}) =>
      ({ tr: n, state: r, dispatch: o }) => {
        var i;
        let { extendEmptyMarkRange: s = !1 } = e,
          { selection: l } = n,
          a = Qt(t, r.schema),
          { $from: c, empty: d, ranges: u } = l;
        if (!o) return !0;
        if (d && s) {
          let { from: f, to: h } = l,
            p = (i = c.marks().find((g) => g.type === a)) == null ? void 0 : i.attrs,
            m = _d(c, a, p);
          (m && ((f = m.from), (h = m.to)), n.removeMark(f, h, a));
        } else
          u.forEach((f) => {
            n.removeMark(f.$from.pos, f.$to.pos, a);
          });
        return (n.removeStoredMark(a), !0);
      },
    OC =
      (t) =>
      ({ tr: e, state: n, dispatch: r }) => {
        let { selection: o } = n,
          i,
          s;
        return (
          typeof t == 'number'
            ? ((i = t), (s = t))
            : t && 'from' in t && 'to' in t
              ? ((i = t.from), (s = t.to))
              : ((i = o.from), (s = o.to)),
          r &&
            e.doc.nodesBetween(i, s, (l, a) => {
              if (l.isText) return;
              let c = { ...l.attrs };
              (delete c.dir, e.setNodeMarkup(a, void 0, c));
            }),
          !0
        );
      },
    DC =
      (t, e = {}) =>
      ({ tr: n, state: r, dispatch: o }) => {
        let i = null,
          s = null,
          l = Vs(typeof t == 'string' ? t : t.name, r.schema);
        if (!l) return !1;
        (l === 'node' && (i = re(t, r.schema)), l === 'mark' && (s = Qt(t, r.schema)));
        let a = !1;
        return (
          n.selection.ranges.forEach((c) => {
            let d = c.$from.pos,
              u = c.$to.pos,
              f,
              h,
              p,
              m;
            (n.selection.empty
              ? r.doc.nodesBetween(d, u, (g, y) => {
                  i &&
                    i === g.type &&
                    ((a = !0),
                    (p = Math.max(y, d)),
                    (m = Math.min(y + g.nodeSize, u)),
                    (f = y),
                    (h = g));
                })
              : r.doc.nodesBetween(d, u, (g, y) => {
                  (y < d &&
                    i &&
                    i === g.type &&
                    ((a = !0),
                    (p = Math.max(y, d)),
                    (m = Math.min(y + g.nodeSize, u)),
                    (f = y),
                    (h = g)),
                    y >= d &&
                      y <= u &&
                      (i &&
                        i === g.type &&
                        ((a = !0), o && n.setNodeMarkup(y, void 0, { ...g.attrs, ...e })),
                      s &&
                        g.marks.length &&
                        g.marks.forEach((b) => {
                          if (s === b.type && ((a = !0), o)) {
                            let x = Math.max(y, d),
                              M = Math.min(y + g.nodeSize, u);
                            n.addMark(x, M, s.create({ ...b.attrs, ...e }));
                          }
                        })));
                }),
              h &&
                (f !== void 0 && o && n.setNodeMarkup(f, void 0, { ...h.attrs, ...e }),
                s &&
                  h.marks.length &&
                  h.marks.forEach((g) => {
                    s === g.type && o && n.addMark(p, m, s.create({ ...g.attrs, ...e }));
                  })));
          }),
          a
        );
      },
    RC =
      (t, e = {}) =>
      ({ state: n, dispatch: r }) => {
        let o = re(t, n.schema);
        return Rp(o, e)(n, r);
      },
    LC =
      (t, e = {}) =>
      ({ state: n, dispatch: r }) => {
        let o = re(t, n.schema);
        return Lp(o, e)(n, r);
      },
    PC = class {
      constructor() {
        this.callbacks = {};
      }
      on(t, e) {
        return (this.callbacks[t] || (this.callbacks[t] = []), this.callbacks[t].push(e), this);
      }
      emit(t, ...e) {
        let n = this.callbacks[t];
        return (n && n.forEach((r) => r.apply(this, e)), this);
      }
      off(t, e) {
        let n = this.callbacks[t];
        return (
          n && (e ? (this.callbacks[t] = n.filter((r) => r !== e)) : delete this.callbacks[t]),
          this
        );
      }
      once(t, e) {
        let n = (...r) => {
          (this.off(t, n), e.apply(this, r));
        };
        return this.on(t, n);
      }
      removeAllListeners() {
        this.callbacks = {};
      }
    },
    Ys = class {
      constructor(t) {
        var e;
        ((this.find = t.find),
          (this.handler = t.handler),
          (this.undoable = (e = t.undoable) != null ? e : !0));
      }
    },
    _C = (t, e) => {
      if (Pd(e)) return e.exec(t);
      let n = e(t);
      if (!n) return null;
      let r = [n.text];
      return (
        (r.index = n.index),
        (r.input = t),
        (r.data = n.data),
        n.replaceWith &&
          (n.text.includes(n.replaceWith) ||
            console.warn(
              '[tiptap warn]: "inputRuleMatch.replaceWith" must be part of "inputRuleMatch.text".'
            ),
          r.push(n.replaceWith)),
        r
      );
    };
  function Ps(t) {
    var e;
    let { editor: n, from: r, to: o, text: i, rules: s, plugin: l } = t,
      { view: a } = n;
    if (a.composing) return !1;
    let c = a.state.doc.resolve(r);
    if (
      c.parent.type.spec.code ||
      ((e = c.nodeBefore || c.nodeAfter) != null && e.marks.find((f) => f.type.spec.code))
    )
      return !1;
    let d = !1,
      u = uC(c) + i;
    return (
      s.forEach((f) => {
        if (d) return;
        let h = _C(u, f.find);
        if (!h) return;
        let p = a.state.tr,
          m = Hs({ state: a.state, transaction: p }),
          g = { from: r - (h[0].length - i.length), to: o },
          { commands: y, chain: b, can: x } = new Fs({ editor: n, state: m });
        f.handler({ state: m, range: g, match: h, commands: y, chain: b, can: x }) === null ||
          !p.steps.length ||
          (f.undoable && p.setMeta(l, { transform: p, from: r, to: o, text: i }),
          a.dispatch(p),
          (d = !0));
      }),
      d
    );
  }
  function BC(t) {
    let { editor: e, rules: n } = t,
      r = new E({
        state: {
          init() {
            return null;
          },
          apply(o, i, s) {
            let l = o.getMeta(r);
            if (l) return l;
            let a = o.getMeta('applyInputRules');
            return (
              a &&
                setTimeout(() => {
                  let { text: d } = a;
                  typeof d == 'string' ? (d = d) : (d = Hd(w.from(d), s.schema));
                  let { from: u } = a,
                    f = u + d.length;
                  Ps({ editor: e, from: u, to: f, text: d, rules: n, plugin: r });
                }),
              o.selectionSet || o.docChanged ? null : i
            );
          },
        },
        props: {
          handleTextInput(o, i, s, l) {
            return Ps({ editor: e, from: i, to: s, text: l, rules: n, plugin: r });
          },
          handleDOMEvents: {
            compositionend: (o) => (
              setTimeout(() => {
                let { $cursor: i } = o.state.selection;
                i && Ps({ editor: e, from: i.pos, to: i.pos, text: '', rules: n, plugin: r });
              }),
              !1
            ),
          },
          handleKeyDown(o, i) {
            if (i.key !== 'Enter') return !1;
            let { $cursor: s } = o.state.selection;
            return s
              ? Ps({
                  editor: e,
                  from: s.pos,
                  to: s.pos,
                  text: `
`,
                  rules: n,
                  plugin: r,
                })
              : !1;
          },
        },
        isInputRules: !0,
      });
    return r;
  }
  function $C(t) {
    return Object.prototype.toString.call(t).slice(8, -1);
  }
  function _s(t) {
    return $C(t) !== 'Object'
      ? !1
      : t.constructor === Object && Object.getPrototypeOf(t) === Object.prototype;
  }
  function xg(t, e) {
    let n = { ...t };
    return (
      _s(t) &&
        _s(e) &&
        Object.keys(e).forEach((r) => {
          _s(e[r]) && _s(t[r]) ? (n[r] = xg(t[r], e[r])) : (n[r] = e[r]);
        }),
      n
    );
  }
  var Kd = class {
      constructor(t = {}) {
        ((this.type = 'extendable'),
          (this.parent = null),
          (this.child = null),
          (this.name = ''),
          (this.config = { name: this.name }),
          (this.config = { ...this.config, ...t }),
          (this.name = this.config.name));
      }
      get options() {
        return { ...(q(R(this, 'addOptions', { name: this.name })) || {}) };
      }
      get storage() {
        return { ...(q(R(this, 'addStorage', { name: this.name, options: this.options })) || {}) };
      }
      configure(t = {}) {
        let e = this.extend({ ...this.config, addOptions: () => xg(this.options, t) });
        return ((e.name = this.name), (e.parent = this.parent), e);
      }
      extend(t = {}) {
        let e = new this.constructor({ ...this.config, ...t });
        return (
          (e.parent = this),
          (this.child = e),
          (e.name = 'name' in t ? t.name : e.parent.name),
          e
        );
      }
    },
    He = class kg extends Kd {
      constructor() {
        (super(...arguments), (this.type = 'mark'));
      }
      static create(e = {}) {
        let n = typeof e == 'function' ? e() : e;
        return new kg(n);
      }
      static handleExit({ editor: e, mark: n }) {
        let { tr: r } = e.state,
          o = e.state.selection.$from;
        if (o.pos === o.end()) {
          let s = o.marks();
          if (!!!s.find((c) => c?.type.name === n.name)) return !1;
          let a = s.find((c) => c?.type.name === n.name);
          return (a && r.removeStoredMark(a), r.insertText(' ', o.pos), e.view.dispatch(r), !0);
        }
        return !1;
      }
      configure(e) {
        return super.configure(e);
      }
      extend(e) {
        let n = typeof e == 'function' ? e() : e;
        return super.extend(n);
      }
    };
  function zC(t) {
    return typeof t == 'number';
  }
  var UC = class {
      constructor(t) {
        ((this.find = t.find), (this.handler = t.handler));
      }
    },
    HC = (t, e, n) => {
      if (Pd(e)) return [...t.matchAll(e)];
      let r = e(t, n);
      return r
        ? r.map((o) => {
            let i = [o.text];
            return (
              (i.index = o.index),
              (i.input = t),
              (i.data = o.data),
              o.replaceWith &&
                (o.text.includes(o.replaceWith) ||
                  console.warn(
                    '[tiptap warn]: "pasteRuleMatch.replaceWith" must be part of "pasteRuleMatch.text".'
                  ),
                i.push(o.replaceWith)),
              i
            );
          })
        : [];
    };
  function FC(t) {
    let { editor: e, state: n, from: r, to: o, rule: i, pasteEvent: s, dropEvent: l } = t,
      { commands: a, chain: c, can: d } = new Fs({ editor: e, state: n }),
      u = [];
    return (
      n.doc.nodesBetween(r, o, (h, p) => {
        var m, g, y, b, x;
        if (
          ((g = (m = h.type) == null ? void 0 : m.spec) != null && g.code) ||
          !(h.isText || h.isTextblock || h.isInline)
        )
          return;
        let M =
            (x = (b = (y = h.content) == null ? void 0 : y.size) != null ? b : h.nodeSize) != null
              ? x
              : 0,
          S = Math.max(r, p),
          O = Math.min(o, p + M);
        if (S >= O) return;
        let v = h.isText ? h.text || '' : h.textBetween(S - p, O - p, void 0, '\uFFFC');
        HC(v, i.find, s).forEach((_) => {
          if (_.index === void 0) return;
          let V = S + _.index + 1,
            pe = V + _[0].length,
            We = { from: n.tr.mapping.map(V), to: n.tr.mapping.map(pe) },
            Ft = i.handler({
              state: n,
              range: We,
              match: _,
              commands: a,
              chain: c,
              can: d,
              pasteEvent: s,
              dropEvent: l,
            });
          u.push(Ft);
        });
      }),
      u.every((h) => h !== null)
    );
  }
  var Bs = null,
    VC = (t) => {
      var e;
      let n = new ClipboardEvent('paste', { clipboardData: new DataTransfer() });
      return ((e = n.clipboardData) == null || e.setData('text/html', t), n);
    };
  function WC(t) {
    let { editor: e, rules: n } = t,
      r = null,
      o = !1,
      i = !1,
      s = typeof ClipboardEvent < 'u' ? new ClipboardEvent('paste') : null,
      l;
    try {
      l = typeof DragEvent < 'u' ? new DragEvent('drop') : null;
    } catch {
      l = null;
    }
    let a = ({ state: d, from: u, to: f, rule: h, pasteEvt: p }) => {
      let m = d.tr,
        g = Hs({ state: d, transaction: m });
      if (
        !(
          !FC({
            editor: e,
            state: g,
            from: Math.max(u - 1, 0),
            to: f.b - 1,
            rule: h,
            pasteEvent: p,
            dropEvent: l,
          }) || !m.steps.length
        )
      ) {
        try {
          l = typeof DragEvent < 'u' ? new DragEvent('drop') : null;
        } catch {
          l = null;
        }
        return ((s = typeof ClipboardEvent < 'u' ? new ClipboardEvent('paste') : null), m);
      }
    };
    return n.map(
      (d) =>
        new E({
          view(u) {
            let f = (p) => {
                var m;
                ((r =
                  (m = u.dom.parentElement) != null && m.contains(p.target)
                    ? u.dom.parentElement
                    : null),
                  r && (Bs = e));
              },
              h = () => {
                Bs && (Bs = null);
              };
            return (
              window.addEventListener('dragstart', f),
              window.addEventListener('dragend', h),
              {
                destroy() {
                  (window.removeEventListener('dragstart', f),
                    window.removeEventListener('dragend', h));
                },
              }
            );
          },
          props: {
            handleDOMEvents: {
              drop: (u, f) => {
                if (((i = r === u.dom.parentElement), (l = f), !i)) {
                  let h = Bs;
                  h?.isEditable &&
                    setTimeout(() => {
                      let p = h.state.selection;
                      p && h.commands.deleteRange({ from: p.from, to: p.to });
                    }, 10);
                }
                return !1;
              },
              paste: (u, f) => {
                var h;
                let p = (h = f.clipboardData) == null ? void 0 : h.getData('text/html');
                return ((s = f), (o = !!p?.includes('data-pm-slice')), !1);
              },
            },
          },
          appendTransaction: (u, f, h) => {
            let p = u[0],
              m = p.getMeta('uiEvent') === 'paste' && !o,
              g = p.getMeta('uiEvent') === 'drop' && !i,
              y = p.getMeta('applyPasteRules'),
              b = !!y;
            if (!m && !g && !b) return;
            if (b) {
              let { text: S } = y;
              typeof S == 'string' ? (S = S) : (S = Hd(w.from(S), h.schema));
              let { from: O } = y,
                v = O + S.length,
                P = VC(S);
              return a({ rule: d, state: h, from: O, to: { b: v }, pasteEvt: P });
            }
            let x = f.doc.content.findDiffStart(h.doc.content),
              M = f.doc.content.findDiffEnd(h.doc.content);
            if (!(!zC(x) || !M || x === M.b))
              return a({ rule: d, state: h, from: x, to: M, pasteEvt: s });
          },
        })
    );
  }
  var Js = class {
    constructor(t, e) {
      ((this.splittableMarks = []),
        (this.editor = e),
        (this.baseExtensions = t),
        (this.extensions = hg(t)),
        (this.schema = iC(this.extensions, e)),
        this.setupExtensions());
    }
    get commands() {
      return this.extensions.reduce((t, e) => {
        let n = {
            name: e.name,
            options: e.options,
            storage: this.editor.extensionStorage[e.name],
            editor: this.editor,
            type: Nd(e.name, this.schema),
          },
          r = R(e, 'addCommands', n);
        return r ? { ...t, ...r() } : t;
      }, {});
    }
    get plugins() {
      let { editor: t } = this;
      return Fd([...this.extensions].reverse()).flatMap((r) => {
        let o = {
            name: r.name,
            options: r.options,
            storage: this.editor.extensionStorage[r.name],
            editor: t,
            type: Nd(r.name, this.schema),
          },
          i = [],
          s = R(r, 'addKeyboardShortcuts', o),
          l = {};
        if (
          (r.type === 'mark' &&
            R(r, 'exitable', o) &&
            (l.ArrowRight = () => He.handleExit({ editor: t, mark: r })),
          s)
        ) {
          let f = Object.fromEntries(
            Object.entries(s()).map(([h, p]) => [h, () => p({ editor: t })])
          );
          l = { ...l, ...f };
        }
        let a = Ym(l);
        i.push(a);
        let c = R(r, 'addInputRules', o);
        if (eg(r, t.options.enableInputRules) && c) {
          let f = c();
          if (f && f.length) {
            let h = BC({ editor: t, rules: f }),
              p = Array.isArray(h) ? h : [h];
            i.push(...p);
          }
        }
        let d = R(r, 'addPasteRules', o);
        if (eg(r, t.options.enablePasteRules) && d) {
          let f = d();
          if (f && f.length) {
            let h = WC({ editor: t, rules: f });
            i.push(...h);
          }
        }
        let u = R(r, 'addProseMirrorPlugins', o);
        if (u) {
          let f = u();
          i.push(...f);
        }
        return i;
      });
    }
    get attributes() {
      return fg(this.extensions);
    }
    get nodeViews() {
      let { editor: t } = this,
        { nodeExtensions: e } = Fr(this.extensions);
      return Object.fromEntries(
        e
          .filter((n) => !!R(n, 'addNodeView'))
          .map((n) => {
            let r = this.attributes.filter((a) => a.type === n.name),
              o = {
                name: n.name,
                options: n.options,
                storage: this.editor.extensionStorage[n.name],
                editor: t,
                type: re(n.name, this.schema),
              },
              i = R(n, 'addNodeView', o);
            if (!i) return [];
            let s = i();
            if (!s) return [];
            let l = (a, c, d, u, f) => {
              let h = Us(a, r);
              return s({
                node: a,
                view: c,
                getPos: d,
                decorations: u,
                innerDecorations: f,
                editor: t,
                extension: n,
                HTMLAttributes: h,
              });
            };
            return [n.name, l];
          })
      );
    }
    get markViews() {
      let { editor: t } = this,
        { markExtensions: e } = Fr(this.extensions);
      return Object.fromEntries(
        e
          .filter((n) => !!R(n, 'addMarkView'))
          .map((n) => {
            let r = this.attributes.filter((l) => l.type === n.name),
              o = {
                name: n.name,
                options: n.options,
                storage: this.editor.extensionStorage[n.name],
                editor: t,
                type: Qt(n.name, this.schema),
              },
              i = R(n, 'addMarkView', o);
            if (!i) return [];
            let s = (l, a, c) => {
              let d = Us(l, r);
              return i()({
                mark: l,
                view: a,
                inline: c,
                editor: t,
                extension: n,
                HTMLAttributes: d,
                updateAttributes: (u) => {
                  tM(l, t, u);
                },
              });
            };
            return [n.name, s];
          })
      );
    }
    setupExtensions() {
      let t = this.extensions;
      ((this.editor.extensionStorage = Object.fromEntries(t.map((e) => [e.name, e.storage]))),
        t.forEach((e) => {
          var n;
          let r = {
            name: e.name,
            options: e.options,
            storage: this.editor.extensionStorage[e.name],
            editor: this.editor,
            type: Nd(e.name, this.schema),
          };
          e.type === 'mark' &&
            ((n = q(R(e, 'keepOnSplit', r))) == null || n) &&
            this.splittableMarks.push(e.name);
          let o = R(e, 'onBeforeCreate', r),
            i = R(e, 'onCreate', r),
            s = R(e, 'onUpdate', r),
            l = R(e, 'onSelectionUpdate', r),
            a = R(e, 'onTransaction', r),
            c = R(e, 'onFocus', r),
            d = R(e, 'onBlur', r),
            u = R(e, 'onDestroy', r);
          (o && this.editor.on('beforeCreate', o),
            i && this.editor.on('create', i),
            s && this.editor.on('update', s),
            l && this.editor.on('selectionUpdate', l),
            a && this.editor.on('transaction', a),
            c && this.editor.on('focus', c),
            d && this.editor.on('blur', d),
            u && this.editor.on('destroy', u));
        }));
    }
  };
  Js.resolve = hg;
  Js.sort = Fd;
  Js.flatten = Ud;
  var jC = {};
  Ld(jC, {
    ClipboardTextSerializer: () => Cg,
    Commands: () => Mg,
    Delete: () => Tg,
    Drop: () => vg,
    Editable: () => Eg,
    FocusEvents: () => Ng,
    Keymap: () => Ig,
    Paste: () => Og,
    Tabindex: () => Dg,
    TextDirection: () => Rg,
    focusEventsPluginKey: () => Ag,
  });
  var B = class Sg extends Kd {
      constructor() {
        (super(...arguments), (this.type = 'extension'));
      }
      static create(e = {}) {
        let n = typeof e == 'function' ? e() : e;
        return new Sg(n);
      }
      configure(e) {
        return super.configure(e);
      }
      extend(e) {
        let n = typeof e == 'function' ? e() : e;
        return super.extend(n);
      }
    },
    Cg = B.create({
      name: 'clipboardTextSerializer',
      addOptions() {
        return { blockSeparator: void 0 };
      },
      addProseMirrorPlugins() {
        return [
          new E({
            key: new I('clipboardTextSerializer'),
            props: {
              clipboardTextSerializer: () => {
                let { editor: t } = this,
                  { state: e, schema: n } = t,
                  { doc: r, selection: o } = e,
                  { ranges: i } = o,
                  s = Math.min(...i.map((d) => d.$from.pos)),
                  l = Math.max(...i.map((d) => d.$to.pos)),
                  a = mg(n);
                return pg(
                  r,
                  { from: s, to: l },
                  {
                    ...(this.options.blockSeparator !== void 0
                      ? { blockSeparator: this.options.blockSeparator }
                      : {}),
                    textSerializers: a,
                  }
                );
              },
            },
          }),
        ];
      },
    }),
    Mg = B.create({
      name: 'commands',
      addCommands() {
        return { ...rg };
      },
    }),
    Tg = B.create({
      name: 'delete',
      onUpdate({ transaction: t, appendedTransactions: e }) {
        var n, r, o;
        let i = () => {
          var s, l, a, c;
          if (
            (c =
              (a =
                (l = (s = this.editor.options.coreExtensionOptions) == null ? void 0 : s.delete) ==
                null
                  ? void 0
                  : l.filterTransaction) == null
                ? void 0
                : a.call(l, t)) != null
              ? c
              : t.getMeta('y-sync$')
          )
            return;
          let d = $d(t.before, [t, ...e]);
          Wd(d).forEach((h) => {
            d.mapping.mapResult(h.oldRange.from).deletedAfter &&
              d.mapping.mapResult(h.oldRange.to).deletedBefore &&
              d.before.nodesBetween(h.oldRange.from, h.oldRange.to, (p, m) => {
                let g = m + p.nodeSize - 2,
                  y = h.oldRange.from <= m && g <= h.oldRange.to;
                this.editor.emit('delete', {
                  type: 'node',
                  node: p,
                  from: m,
                  to: g,
                  newFrom: d.mapping.map(m),
                  newTo: d.mapping.map(g),
                  deletedRange: h.oldRange,
                  newRange: h.newRange,
                  partial: !y,
                  editor: this.editor,
                  transaction: t,
                  combinedTransform: d,
                });
              });
          });
          let f = d.mapping;
          d.steps.forEach((h, p) => {
            var m, g;
            if (h instanceof jt) {
              let y = f.slice(p).map(h.from, -1),
                b = f.slice(p).map(h.to),
                x = f.invert().map(y, -1),
                M = f.invert().map(b),
                S = (m = d.doc.nodeAt(y - 1)) == null ? void 0 : m.marks.some((v) => v.eq(h.mark)),
                O = (g = d.doc.nodeAt(b)) == null ? void 0 : g.marks.some((v) => v.eq(h.mark));
              this.editor.emit('delete', {
                type: 'mark',
                mark: h.mark,
                from: h.from,
                to: h.to,
                deletedRange: { from: x, to: M },
                newRange: { from: y, to: b },
                partial: !!(O || S),
                editor: this.editor,
                transaction: t,
                combinedTransform: d,
              });
            }
          });
        };
        (o =
          (r = (n = this.editor.options.coreExtensionOptions) == null ? void 0 : n.delete) == null
            ? void 0
            : r.async) == null || o
          ? setTimeout(i, 0)
          : i();
      },
    }),
    vg = B.create({
      name: 'drop',
      addProseMirrorPlugins() {
        return [
          new E({
            key: new I('tiptapDrop'),
            props: {
              handleDrop: (t, e, n, r) => {
                this.editor.emit('drop', { editor: this.editor, event: e, slice: n, moved: r });
              },
            },
          }),
        ];
      },
    }),
    Eg = B.create({
      name: 'editable',
      addProseMirrorPlugins() {
        return [
          new E({
            key: new I('editable'),
            props: { editable: () => this.editor.options.editable },
          }),
        ];
      },
    }),
    Ag = new I('focusEvents'),
    Ng = B.create({
      name: 'focusEvents',
      addProseMirrorPlugins() {
        let { editor: t } = this;
        return [
          new E({
            key: Ag,
            props: {
              handleDOMEvents: {
                focus: (e, n) => {
                  t.isFocused = !0;
                  let r = t.state.tr.setMeta('focus', { event: n }).setMeta('addToHistory', !1);
                  return (e.dispatch(r), !1);
                },
                blur: (e, n) => {
                  t.isFocused = !1;
                  let r = t.state.tr.setMeta('blur', { event: n }).setMeta('addToHistory', !1);
                  return (e.dispatch(r), !1);
                },
              },
            },
          }),
        ];
      },
    }),
    Ig = B.create({
      name: 'keymap',
      addKeyboardShortcuts() {
        let t = () =>
            this.editor.commands.first(({ commands: s }) => [
              () => s.undoInputRule(),
              () =>
                s.command(({ tr: l }) => {
                  let { selection: a, doc: c } = l,
                    { empty: d, $anchor: u } = a,
                    { pos: f, parent: h } = u,
                    p = u.parent.isTextblock && f > 0 ? l.doc.resolve(f - 1) : u,
                    m = p.parent.type.spec.isolating,
                    g = u.pos - u.parentOffset,
                    y = m && p.parent.childCount === 1 ? g === u.pos : D.atStart(c).from === f;
                  return !d ||
                    !h.type.isTextblock ||
                    h.textContent.length ||
                    !y ||
                    (y && u.parent.type.name === 'paragraph')
                    ? !1
                    : s.clearNodes();
                }),
              () => s.deleteSelection(),
              () => s.joinBackward(),
              () => s.selectNodeBackward(),
            ]),
          e = () =>
            this.editor.commands.first(({ commands: s }) => [
              () => s.deleteSelection(),
              () => s.deleteCurrentNode(),
              () => s.joinForward(),
              () => s.selectNodeForward(),
            ]),
          r = {
            Enter: () =>
              this.editor.commands.first(({ commands: s }) => [
                () => s.newlineInCode(),
                () => s.createParagraphNear(),
                () => s.liftEmptyBlock(),
                () => s.splitBlock(),
              ]),
            'Mod-Enter': () => this.editor.commands.exitCode(),
            Backspace: t,
            'Mod-Backspace': t,
            'Shift-Backspace': t,
            Delete: e,
            'Mod-Delete': e,
            'Mod-a': () => this.editor.commands.selectAll(),
          },
          o = { ...r },
          i = {
            ...r,
            'Ctrl-h': t,
            'Alt-Backspace': t,
            'Ctrl-d': e,
            'Ctrl-Alt-Backspace': e,
            'Alt-Delete': e,
            'Alt-d': e,
            'Ctrl-a': () => this.editor.commands.selectTextblockStart(),
            'Ctrl-e': () => this.editor.commands.selectTextblockEnd(),
          };
        return Bd() || ag() ? i : o;
      },
      addProseMirrorPlugins() {
        return [
          new E({
            key: new I('clearDocument'),
            appendTransaction: (t, e, n) => {
              if (t.some((m) => m.getMeta('composition'))) return;
              let r = t.some((m) => m.docChanged) && !e.doc.eq(n.doc),
                o = t.some((m) => m.getMeta('preventClearDocument'));
              if (!r || o) return;
              let { empty: i, from: s, to: l } = e.selection,
                a = D.atStart(e.doc).from,
                c = D.atEnd(e.doc).to;
              if (i || !(s === a && l === c) || !Go(n.doc)) return;
              let f = n.tr,
                h = Hs({ state: n, transaction: f }),
                { commands: p } = new Fs({ editor: this.editor, state: h });
              if ((p.clearNodes(), !!f.steps.length)) return f;
            },
          }),
        ];
      },
    }),
    Og = B.create({
      name: 'paste',
      addProseMirrorPlugins() {
        return [
          new E({
            key: new I('tiptapPaste'),
            props: {
              handlePaste: (t, e, n) => {
                this.editor.emit('paste', { editor: this.editor, event: e, slice: n });
              },
            },
          }),
        ];
      },
    }),
    Dg = B.create({
      name: 'tabindex',
      addProseMirrorPlugins() {
        return [
          new E({
            key: new I('tabindex'),
            props: { attributes: () => (this.editor.isEditable ? { tabindex: '0' } : {}) },
          }),
        ];
      },
    }),
    Rg = B.create({
      name: 'textDirection',
      addOptions() {
        return { direction: void 0 };
      },
      addGlobalAttributes() {
        if (!this.options.direction) return [];
        let { nodeExtensions: t } = Fr(this.extensions);
        return [
          {
            types: t.filter((e) => e.name !== 'text').map((e) => e.name),
            attributes: {
              dir: {
                default: this.options.direction,
                parseHTML: (e) => {
                  let n = e.getAttribute('dir');
                  return n && (n === 'ltr' || n === 'rtl' || n === 'auto')
                    ? n
                    : this.options.direction;
                },
                renderHTML: (e) => (e.dir ? { dir: e.dir } : {}),
              },
            },
          },
        ];
      },
      addProseMirrorPlugins() {
        return [
          new E({
            key: new I('textDirection'),
            props: {
              attributes: () => {
                let t = this.options.direction;
                return t ? { dir: t } : {};
              },
            },
          }),
        ];
      },
    }),
    KC = class Hr {
      constructor(e, n, r = !1, o = null) {
        ((this.currentNode = null),
          (this.actualDepth = null),
          (this.isBlock = r),
          (this.resolvedPos = e),
          (this.editor = n),
          (this.currentNode = o));
      }
      get name() {
        return this.node.type.name;
      }
      get node() {
        return this.currentNode || this.resolvedPos.node();
      }
      get element() {
        return this.editor.view.domAtPos(this.pos).node;
      }
      get depth() {
        var e;
        return (e = this.actualDepth) != null ? e : this.resolvedPos.depth;
      }
      get pos() {
        return this.resolvedPos.pos;
      }
      get content() {
        return this.node.content;
      }
      set content(e) {
        let n = this.from,
          r = this.to;
        if (this.isBlock) {
          if (this.content.size === 0) {
            console.error(
              `You can\u2019t set content on a block node. Tried to set content on ${this.name} at ${this.pos}`
            );
            return;
          }
          ((n = this.from + 1), (r = this.to - 1));
        }
        this.editor.commands.insertContentAt({ from: n, to: r }, e);
      }
      get attributes() {
        return this.node.attrs;
      }
      get textContent() {
        return this.node.textContent;
      }
      get size() {
        return this.node.nodeSize;
      }
      get from() {
        return this.isBlock ? this.pos : this.resolvedPos.start(this.resolvedPos.depth);
      }
      get range() {
        return { from: this.from, to: this.to };
      }
      get to() {
        return this.isBlock
          ? this.pos + this.size
          : this.resolvedPos.end(this.resolvedPos.depth) + (this.node.isText ? 0 : 1);
      }
      get parent() {
        if (this.depth === 0) return null;
        let e = this.resolvedPos.start(this.resolvedPos.depth - 1),
          n = this.resolvedPos.doc.resolve(e);
        return new Hr(n, this.editor);
      }
      get before() {
        let e = this.resolvedPos.doc.resolve(this.from - (this.isBlock ? 1 : 2));
        return (
          e.depth !== this.depth && (e = this.resolvedPos.doc.resolve(this.from - 3)),
          new Hr(e, this.editor)
        );
      }
      get after() {
        let e = this.resolvedPos.doc.resolve(this.to + (this.isBlock ? 2 : 1));
        return (
          e.depth !== this.depth && (e = this.resolvedPos.doc.resolve(this.to + 3)),
          new Hr(e, this.editor)
        );
      }
      get children() {
        let e = [];
        return (
          this.node.content.forEach((n, r) => {
            let o = n.isBlock && !n.isTextblock,
              i = n.isAtom && !n.isText,
              s = this.pos + r + (i ? 0 : 1);
            if (s < 0 || s > this.resolvedPos.doc.nodeSize - 2) return;
            let l = this.resolvedPos.doc.resolve(s);
            if (!o && l.depth <= this.depth) return;
            let a = new Hr(l, this.editor, o, o ? n : null);
            (o && (a.actualDepth = this.depth + 1),
              e.push(new Hr(l, this.editor, o, o ? n : null)));
          }),
          e
        );
      }
      get firstChild() {
        return this.children[0] || null;
      }
      get lastChild() {
        let e = this.children;
        return e[e.length - 1] || null;
      }
      closest(e, n = {}) {
        let r = null,
          o = this.parent;
        for (; o && !r; ) {
          if (o.node.type.name === e)
            if (Object.keys(n).length > 0) {
              let i = o.node.attrs,
                s = Object.keys(n);
              for (let l = 0; l < s.length; l += 1) {
                let a = s[l];
                if (i[a] !== n[a]) break;
              }
            } else r = o;
          o = o.parent;
        }
        return r;
      }
      querySelector(e, n = {}) {
        return this.querySelectorAll(e, n, !0)[0] || null;
      }
      querySelectorAll(e, n = {}, r = !1) {
        let o = [];
        if (!this.children || this.children.length === 0) return o;
        let i = Object.keys(n);
        return (
          this.children.forEach((s) => {
            (r && o.length > 0) ||
              (s.node.type.name === e && i.every((a) => n[a] === s.node.attrs[a]) && o.push(s),
              !(r && o.length > 0) && (o = o.concat(s.querySelectorAll(e, n, r))));
          }),
          o
        );
      }
      setAttribute(e) {
        let { tr: n } = this.editor.state;
        (n.setNodeMarkup(this.from, void 0, { ...this.node.attrs, ...e }),
          this.editor.view.dispatch(n));
      }
    },
    qC = `.ProseMirror {
  position: relative;
}

.ProseMirror {
  word-wrap: break-word;
  white-space: pre-wrap;
  white-space: break-spaces;
  -webkit-font-variant-ligatures: none;
  font-variant-ligatures: none;
  font-feature-settings: "liga" 0; /* the above doesn't seem to work in Edge */
}

.ProseMirror [contenteditable="false"] {
  white-space: normal;
}

.ProseMirror [contenteditable="false"] [contenteditable="true"] {
  white-space: pre-wrap;
}

.ProseMirror pre {
  white-space: pre-wrap;
}

img.ProseMirror-separator {
  display: inline !important;
  border: none !important;
  margin: 0 !important;
  width: 0 !important;
  height: 0 !important;
}

.ProseMirror-gapcursor {
  display: none;
  pointer-events: none;
  position: absolute;
  margin: 0;
}

.ProseMirror-gapcursor:after {
  content: "";
  display: block;
  position: absolute;
  top: -2px;
  width: 20px;
  border-top: 1px solid black;
  animation: ProseMirror-cursor-blink 1.1s steps(2, start) infinite;
}

@keyframes ProseMirror-cursor-blink {
  to {
    visibility: hidden;
  }
}

.ProseMirror-hideselection *::selection {
  background: transparent;
}

.ProseMirror-hideselection *::-moz-selection {
  background: transparent;
}

.ProseMirror-hideselection * {
  caret-color: transparent;
}

.ProseMirror-focused .ProseMirror-gapcursor {
  display: block;
}`;
  function YC(t, e, n) {
    let r = document.querySelector(`style[data-tiptap-style${n ? `-${n}` : ''}]`);
    if (r !== null) return r;
    let o = document.createElement('style');
    return (
      e && o.setAttribute('nonce', e),
      o.setAttribute(`data-tiptap-style${n ? `-${n}` : ''}`, ''),
      (o.innerHTML = t),
      document.getElementsByTagName('head')[0].appendChild(o),
      o
    );
  }
  var Lg = class extends PC {
    constructor(t = {}) {
      (super(),
        (this.css = null),
        (this.className = 'tiptap'),
        (this.editorView = null),
        (this.isFocused = !1),
        (this.isInitialized = !1),
        (this.extensionStorage = {}),
        (this.instanceId = Math.random().toString(36).slice(2, 9)),
        (this.options = {
          element: typeof document < 'u' ? document.createElement('div') : null,
          content: '',
          injectCSS: !0,
          injectNonce: void 0,
          extensions: [],
          autofocus: !1,
          editable: !0,
          textDirection: void 0,
          editorProps: {},
          parseOptions: {},
          coreExtensionOptions: {},
          enableInputRules: !0,
          enablePasteRules: !0,
          enableCoreExtensions: !0,
          enableContentCheck: !1,
          emitContentError: !1,
          onBeforeCreate: () => null,
          onCreate: () => null,
          onMount: () => null,
          onUnmount: () => null,
          onUpdate: () => null,
          onSelectionUpdate: () => null,
          onTransaction: () => null,
          onFocus: () => null,
          onBlur: () => null,
          onDestroy: () => null,
          onContentError: ({ error: r }) => {
            throw r;
          },
          onPaste: () => null,
          onDrop: () => null,
          onDelete: () => null,
        }),
        (this.isCapturingTransaction = !1),
        (this.capturedTransaction = null),
        (this.utils = { getUpdatedPosition: jd, createMappablePosition: hC }),
        this.setOptions(t),
        this.createExtensionManager(),
        this.createCommandManager(),
        this.createSchema(),
        this.on('beforeCreate', this.options.onBeforeCreate),
        this.emit('beforeCreate', { editor: this }),
        this.on('mount', this.options.onMount),
        this.on('unmount', this.options.onUnmount),
        this.on('contentError', this.options.onContentError),
        this.on('create', this.options.onCreate),
        this.on('update', this.options.onUpdate),
        this.on('selectionUpdate', this.options.onSelectionUpdate),
        this.on('transaction', this.options.onTransaction),
        this.on('focus', this.options.onFocus),
        this.on('blur', this.options.onBlur),
        this.on('destroy', this.options.onDestroy),
        this.on('drop', ({ event: r, slice: o, moved: i }) => this.options.onDrop(r, o, i)),
        this.on('paste', ({ event: r, slice: o }) => this.options.onPaste(r, o)),
        this.on('delete', this.options.onDelete));
      let e = this.createDoc(),
        n = sg(e, this.options.autofocus);
      ((this.editorState = bs.create({ doc: e, schema: this.schema, selection: n || void 0 })),
        this.options.element && this.mount(this.options.element));
    }
    mount(t) {
      if (typeof document > 'u')
        throw new Error(
          "[tiptap error]: The editor cannot be mounted because there is no 'document' defined in this environment."
        );
      (this.createView(t),
        this.emit('mount', { editor: this }),
        this.css && !document.head.contains(this.css) && document.head.appendChild(this.css),
        window.setTimeout(() => {
          this.isDestroyed ||
            (this.options.autofocus !== !1 &&
              this.options.autofocus !== null &&
              this.commands.focus(this.options.autofocus),
            this.emit('create', { editor: this }),
            (this.isInitialized = !0));
        }, 0));
    }
    unmount() {
      if (this.editorView) {
        let t = this.editorView.dom;
        (t?.editor && delete t.editor, this.editorView.destroy());
      }
      if (
        ((this.editorView = null),
        (this.isInitialized = !1),
        this.css && !document.querySelectorAll(`.${this.className}`).length)
      )
        try {
          typeof this.css.remove == 'function'
            ? this.css.remove()
            : this.css.parentNode && this.css.parentNode.removeChild(this.css);
        } catch (t) {
          console.warn('Failed to remove CSS element:', t);
        }
      ((this.css = null), this.emit('unmount', { editor: this }));
    }
    get storage() {
      return this.extensionStorage;
    }
    get commands() {
      return this.commandManager.commands;
    }
    chain() {
      return this.commandManager.chain();
    }
    can() {
      return this.commandManager.can();
    }
    injectCSS() {
      this.options.injectCSS &&
        typeof document < 'u' &&
        (this.css = YC(qC, this.options.injectNonce));
    }
    setOptions(t = {}) {
      ((this.options = { ...this.options, ...t }),
        !(!this.editorView || !this.state || this.isDestroyed) &&
          (this.options.editorProps && this.view.setProps(this.options.editorProps),
          this.view.updateState(this.state)));
    }
    setEditable(t, e = !0) {
      (this.setOptions({ editable: t }),
        e &&
          this.emit('update', {
            editor: this,
            transaction: this.state.tr,
            appendedTransactions: [],
          }));
    }
    get isEditable() {
      return this.options.editable && this.view && this.view.editable;
    }
    get view() {
      return this.editorView
        ? this.editorView
        : new Proxy(
            {
              state: this.editorState,
              updateState: (t) => {
                this.editorState = t;
              },
              dispatch: (t) => {
                this.dispatchTransaction(t);
              },
              composing: !1,
              dragging: null,
              editable: !0,
              isDestroyed: !1,
            },
            {
              get: (t, e) => {
                if (this.editorView) return this.editorView[e];
                if (e === 'state') return this.editorState;
                if (e in t) return Reflect.get(t, e);
                throw new Error(
                  `[tiptap error]: The editor view is not available. Cannot access view['${e}']. The editor may not be mounted yet.`
                );
              },
            }
          );
    }
    get state() {
      return (this.editorView && (this.editorState = this.view.state), this.editorState);
    }
    registerPlugin(t, e) {
      let n = ug(e) ? e(t, [...this.state.plugins]) : [...this.state.plugins, t],
        r = this.state.reconfigure({ plugins: n });
      return (this.view.updateState(r), r);
    }
    unregisterPlugin(t) {
      if (this.isDestroyed) return;
      let e = this.state.plugins,
        n = e;
      if (
        ([].concat(t).forEach((o) => {
          let i = typeof o == 'string' ? `${o}$` : o.key;
          n = n.filter((s) => !s.key.startsWith(i));
        }),
        e.length === n.length)
      )
        return;
      let r = this.state.reconfigure({ plugins: n });
      return (this.view.updateState(r), r);
    }
    createExtensionManager() {
      var t, e;
      let r = [
        ...(this.options.enableCoreExtensions
          ? [
              Eg,
              Cg.configure({
                blockSeparator:
                  (e =
                    (t = this.options.coreExtensionOptions) == null
                      ? void 0
                      : t.clipboardTextSerializer) == null
                    ? void 0
                    : e.blockSeparator,
              }),
              Mg,
              Ng,
              Ig,
              Dg,
              vg,
              Og,
              Tg,
              Rg.configure({ direction: this.options.textDirection }),
            ].filter((o) =>
              typeof this.options.enableCoreExtensions == 'object'
                ? this.options.enableCoreExtensions[o.name] !== !1
                : !0
            )
          : []),
        ...this.options.extensions,
      ].filter((o) => ['extension', 'node', 'mark'].includes(o?.type));
      this.extensionManager = new Js(r, this);
    }
    createCommandManager() {
      this.commandManager = new Fs({ editor: this });
    }
    createSchema() {
      this.schema = this.extensionManager.schema;
    }
    createDoc() {
      let t;
      try {
        t = Dd(this.options.content, this.schema, this.options.parseOptions, {
          errorOnInvalidContent: this.options.enableContentCheck,
        });
      } catch (e) {
        if (
          !(e instanceof Error) ||
          ![
            '[tiptap error]: Invalid JSON content',
            '[tiptap error]: Invalid HTML content',
          ].includes(e.message)
        )
          throw e;
        (this.emit('contentError', {
          editor: this,
          error: e,
          disableCollaboration: () => {
            ('collaboration' in this.storage &&
              typeof this.storage.collaboration == 'object' &&
              this.storage.collaboration &&
              (this.storage.collaboration.isDisabled = !0),
              (this.options.extensions = this.options.extensions.filter(
                (n) => n.name !== 'collaboration'
              )),
              this.createExtensionManager());
          },
        }),
          (t = Dd(this.options.content, this.schema, this.options.parseOptions, {
            errorOnInvalidContent: !1,
          })));
      }
      return t;
    }
    createView(t) {
      var e;
      this.editorView = new jo(t, {
        ...this.options.editorProps,
        attributes: {
          role: 'textbox',
          ...((e = this.options.editorProps) == null ? void 0 : e.attributes),
        },
        dispatchTransaction: this.dispatchTransaction.bind(this),
        state: this.editorState,
        markViews: this.extensionManager.markViews,
        nodeViews: this.extensionManager.nodeViews,
      });
      let n = this.state.reconfigure({ plugins: this.extensionManager.plugins });
      (this.view.updateState(n), this.prependClass(), this.injectCSS());
      let r = this.view.dom;
      r.editor = this;
    }
    createNodeViews() {
      this.view.isDestroyed ||
        this.view.setProps({
          markViews: this.extensionManager.markViews,
          nodeViews: this.extensionManager.nodeViews,
        });
    }
    prependClass() {
      this.view.dom.className = `${this.className} ${this.view.dom.className}`;
    }
    captureTransaction(t) {
      ((this.isCapturingTransaction = !0), t(), (this.isCapturingTransaction = !1));
      let e = this.capturedTransaction;
      return ((this.capturedTransaction = null), e);
    }
    dispatchTransaction(t) {
      if (this.view.isDestroyed) return;
      if (this.isCapturingTransaction) {
        if (!this.capturedTransaction) {
          this.capturedTransaction = t;
          return;
        }
        t.steps.forEach((c) => {
          var d;
          return (d = this.capturedTransaction) == null ? void 0 : d.step(c);
        });
        return;
      }
      let { state: e, transactions: n } = this.state.applyTransaction(t),
        r = !this.state.selection.eq(e.selection),
        o = n.includes(t),
        i = this.state;
      if ((this.emit('beforeTransaction', { editor: this, transaction: t, nextState: e }), !o))
        return;
      (this.view.updateState(e),
        this.emit('transaction', {
          editor: this,
          transaction: t,
          appendedTransactions: n.slice(1),
        }),
        r && this.emit('selectionUpdate', { editor: this, transaction: t }));
      let s = n.findLast((c) => c.getMeta('focus') || c.getMeta('blur')),
        l = s?.getMeta('focus'),
        a = s?.getMeta('blur');
      (l && this.emit('focus', { editor: this, event: l.event, transaction: s }),
        a && this.emit('blur', { editor: this, event: a.event, transaction: s }),
        !(t.getMeta('preventUpdate') || !n.some((c) => c.docChanged) || i.doc.eq(e.doc)) &&
          this.emit('update', { editor: this, transaction: t, appendedTransactions: n.slice(1) }));
    }
    getAttributes(t) {
      return Vd(this.state, t);
    }
    isActive(t, e) {
      let n = typeof t == 'string' ? t : null,
        r = typeof t == 'string' ? e : t;
      return fC(this.state, n, r);
    }
    getJSON() {
      return this.state.doc.toJSON();
    }
    getHTML() {
      return Hd(this.state.doc.content, this.schema);
    }
    getText(t) {
      let {
        blockSeparator: e = `

`,
        textSerializers: n = {},
      } = t || {};
      return lC(this.state.doc, {
        blockSeparator: e,
        textSerializers: { ...mg(this.schema), ...n },
      });
    }
    get isEmpty() {
      return Go(this.state.doc);
    }
    destroy() {
      (this.emit('destroy'), this.unmount(), this.removeAllListeners());
    }
    get isDestroyed() {
      var t, e;
      return (e = (t = this.editorView) == null ? void 0 : t.isDestroyed) != null ? e : !0;
    }
    $node(t, e) {
      var n;
      return ((n = this.$doc) == null ? void 0 : n.querySelector(t, e)) || null;
    }
    $nodes(t, e) {
      var n;
      return ((n = this.$doc) == null ? void 0 : n.querySelectorAll(t, e)) || null;
    }
    $pos(t) {
      let e = this.state.doc.resolve(t);
      return new KC(e, this);
    }
    get $doc() {
      return this.$pos(0);
    }
  };
  function vt(t) {
    return new Ys({
      find: t.find,
      handler: ({ state: e, range: n, match: r }) => {
        let o = q(t.getAttributes, void 0, r);
        if (o === !1 || o === null) return null;
        let { tr: i } = e,
          s = r[r.length - 1],
          l = r[0];
        if (s) {
          let a = l.search(/\S/),
            c = n.from + l.indexOf(s),
            d = c + s.length;
          if (
            js(n.from, n.to, e.doc)
              .filter((h) => h.mark.type.excluded.find((m) => m === t.type && m !== h.mark.type))
              .filter((h) => h.to > c).length
          )
            return null;
          (d < n.to && i.delete(d, n.to), c > n.from && i.delete(n.from + a, c));
          let f = n.from + a + s.length;
          (i.addMark(n.from + a, f, t.type.create(o || {})), i.removeStoredMark(t.type));
        }
      },
      undoable: t.undoable,
    });
  }
  function Pg(t) {
    return new Ys({
      find: t.find,
      handler: ({ state: e, range: n, match: r }) => {
        let o = q(t.getAttributes, void 0, r) || {},
          { tr: i } = e,
          s = n.from,
          l = n.to,
          a = t.type.create(o);
        if (r[1]) {
          let c = r[0].lastIndexOf(r[1]),
            d = s + c;
          d > l ? (d = l) : (l = d + r[1].length);
          let u = r[0][r[0].length - 1];
          (i.insertText(u, s + r[0].length - 1), i.replaceWith(d, l, a));
        } else if (r[0]) {
          let c = t.type.isInline ? s : s - 1;
          i.insert(c, t.type.create(o)).delete(i.mapping.map(s), i.mapping.map(l));
        }
        i.scrollIntoView();
      },
      undoable: t.undoable,
    });
  }
  function Xo(t) {
    return new Ys({
      find: t.find,
      handler: ({ state: e, range: n, match: r }) => {
        let o = e.doc.resolve(n.from),
          i = q(t.getAttributes, void 0, r) || {};
        if (!o.node(-1).canReplaceWith(o.index(-1), o.indexAfter(-1), t.type)) return null;
        e.tr.delete(n.from, n.to).setBlockType(n.from, n.from, t.type, i);
      },
      undoable: t.undoable,
    });
  }
  function Et(t) {
    return new Ys({
      find: t.find,
      handler: ({ state: e, range: n, match: r, chain: o }) => {
        let i = q(t.getAttributes, void 0, r) || {},
          s = e.tr.delete(n.from, n.to),
          a = s.doc.resolve(n.from).blockRange(),
          c = a && Ir(a, t.type, i);
        if (!c) return null;
        if ((s.wrap(a, c), t.keepMarks && t.editor)) {
          let { selection: u, storedMarks: f } = e,
            { splittableMarks: h } = t.editor.extensionManager,
            p = f || (u.$to.parentOffset && u.$from.marks());
          if (p) {
            let m = p.filter((g) => h.includes(g.type.name));
            s.ensureMarks(m);
          }
        }
        if (t.keepAttributes) {
          let u =
            t.type.name === 'bulletList' || t.type.name === 'orderedList' ? 'listItem' : 'taskList';
          o().updateAttributes(u, i).run();
        }
        let d = s.doc.resolve(n.from - 1).nodeBefore;
        d &&
          d.type === t.type &&
          ot(s.doc, n.from - 1) &&
          (!t.joinPredicate || t.joinPredicate(r, d)) &&
          s.join(n.from - 1);
      },
      undoable: t.undoable,
    });
  }
  function _g(t, e) {
    let { selection: n } = t,
      { $from: r } = n;
    if (n instanceof N) {
      let i = r.index();
      return r.parent.canReplaceWith(i, i + 1, e);
    }
    let o = r.depth;
    for (; o >= 0; ) {
      let i = r.index(o);
      if (r.node(o).contentMatchAt(i).matchType(e)) return !0;
      o -= 1;
    }
    return !1;
  }
  function Bg(t) {
    return t.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&');
  }
  var JC = {};
  Ld(JC, {
    createAtomBlockMarkdownSpec: () => GC,
    createBlockMarkdownSpec: () => XC,
    createInlineMarkdownSpec: () => eM,
    parseAttributes: () => qd,
    parseIndentedBlocks: () => Gs,
    renderNestedMarkdownContent: () => Qo,
    serializeAttributes: () => Yd,
  });
  function qd(t) {
    if (!t?.trim()) return {};
    let e = {},
      n = [],
      r = t.replace(/["']([^"']*)["']/g, (c) => (n.push(c), `__QUOTED_${n.length - 1}__`)),
      o = r.match(/(?:^|\s)\.([a-zA-Z][\w-]*)/g);
    if (o) {
      let c = o.map((d) => d.trim().slice(1));
      e.class = c.join(' ');
    }
    let i = r.match(/(?:^|\s)#([a-zA-Z][\w-]*)/);
    i && (e.id = i[1]);
    let s = /([a-zA-Z][\w-]*)\s*=\s*(__QUOTED_\d+__)/g;
    Array.from(r.matchAll(s)).forEach(([, c, d]) => {
      var u;
      let f = parseInt(((u = d.match(/__QUOTED_(\d+)__/)) == null ? void 0 : u[1]) || '0', 10),
        h = n[f];
      h && (e[c] = h.slice(1, -1));
    });
    let a = r
      .replace(/(?:^|\s)\.([a-zA-Z][\w-]*)/g, '')
      .replace(/(?:^|\s)#([a-zA-Z][\w-]*)/g, '')
      .replace(/([a-zA-Z][\w-]*)\s*=\s*__QUOTED_\d+__/g, '')
      .trim();
    return (
      a &&
        a
          .split(/\s+/)
          .filter(Boolean)
          .forEach((d) => {
            d.match(/^[a-zA-Z][\w-]*$/) && (e[d] = !0);
          }),
      e
    );
  }
  function Yd(t) {
    if (!t || Object.keys(t).length === 0) return '';
    let e = [];
    return (
      t.class &&
        String(t.class)
          .split(/\s+/)
          .filter(Boolean)
          .forEach((r) => e.push(`.${r}`)),
      t.id && e.push(`#${t.id}`),
      Object.entries(t).forEach(([n, r]) => {
        n === 'class' ||
          n === 'id' ||
          (r === !0 ? e.push(n) : r !== !1 && r != null && e.push(`${n}="${String(r)}"`));
      }),
      e.join(' ')
    );
  }
  function GC(t) {
    let {
        nodeName: e,
        name: n,
        parseAttributes: r = qd,
        serializeAttributes: o = Yd,
        defaultAttributes: i = {},
        requiredAttributes: s = [],
        allowedAttributes: l,
      } = t,
      a = n || e,
      c = (d) => {
        if (!l) return d;
        let u = {};
        return (
          l.forEach((f) => {
            f in d && (u[f] = d[f]);
          }),
          u
        );
      };
    return {
      parseMarkdown: (d, u) => {
        let f = { ...i, ...d.attributes };
        return u.createNode(e, f, []);
      },
      markdownTokenizer: {
        name: e,
        level: 'block',
        start(d) {
          var u;
          let f = new RegExp(`^:::${a}(?:\\s|$)`, 'm'),
            h = (u = d.match(f)) == null ? void 0 : u.index;
          return h !== void 0 ? h : -1;
        },
        tokenize(d, u, f) {
          let h = new RegExp(`^:::${a}(?:\\s+\\{([^}]*)\\})?\\s*:::(?:\\n|$)`),
            p = d.match(h);
          if (!p) return;
          let m = p[1] || '',
            g = r(m);
          if (!s.find((b) => !(b in g))) return { type: e, raw: p[0], attributes: g };
        },
      },
      renderMarkdown: (d) => {
        let u = c(d.attrs || {}),
          f = o(u),
          h = f ? ` {${f}}` : '';
        return `:::${a}${h} :::`;
      },
    };
  }
  function XC(t) {
    let {
        nodeName: e,
        name: n,
        getContent: r,
        parseAttributes: o = qd,
        serializeAttributes: i = Yd,
        defaultAttributes: s = {},
        content: l = 'block',
        allowedAttributes: a,
      } = t,
      c = n || e,
      d = (u) => {
        if (!a) return u;
        let f = {};
        return (
          a.forEach((h) => {
            h in u && (f[h] = u[h]);
          }),
          f
        );
      };
    return {
      parseMarkdown: (u, f) => {
        let h;
        if (r) {
          let m = r(u);
          h = typeof m == 'string' ? [{ type: 'text', text: m }] : m;
        } else
          l === 'block'
            ? (h = f.parseChildren(u.tokens || []))
            : (h = f.parseInline(u.tokens || []));
        let p = { ...s, ...u.attributes };
        return f.createNode(e, p, h);
      },
      markdownTokenizer: {
        name: e,
        level: 'block',
        start(u) {
          var f;
          let h = new RegExp(`^:::${c}`, 'm'),
            p = (f = u.match(h)) == null ? void 0 : f.index;
          return p !== void 0 ? p : -1;
        },
        tokenize(u, f, h) {
          var p;
          let m = new RegExp(`^:::${c}(?:\\s+\\{([^}]*)\\})?\\s*\\n`),
            g = u.match(m);
          if (!g) return;
          let [y, b = ''] = g,
            x = o(b),
            M = 1,
            S = y.length,
            O = '',
            v = /^:::([\w-]*)(\s.*)?/gm,
            P = u.slice(S);
          for (v.lastIndex = 0; ; ) {
            let _ = v.exec(P);
            if (_ === null) break;
            let V = _.index,
              pe = _[1];
            if (!((p = _[2]) != null && p.endsWith(':::'))) {
              if (pe) M += 1;
              else if (((M -= 1), M === 0)) {
                let We = P.slice(0, V);
                O = We.trim();
                let Ft = u.slice(0, S + V + _[0].length),
                  $e = [];
                if (O)
                  if (l === 'block')
                    for (
                      $e = h.blockTokens(We),
                        $e.forEach((ye) => {
                          ye.text &&
                            (!ye.tokens || ye.tokens.length === 0) &&
                            (ye.tokens = h.inlineTokens(ye.text));
                        });
                      $e.length > 0;
                    ) {
                      let ye = $e[$e.length - 1];
                      if (ye.type === 'paragraph' && (!ye.text || ye.text.trim() === '')) $e.pop();
                      else break;
                    }
                  else $e = h.inlineTokens(O);
                return { type: e, raw: Ft, attributes: x, content: O, tokens: $e };
              }
            }
          }
        },
      },
      renderMarkdown: (u, f) => {
        let h = d(u.attrs || {}),
          p = i(h),
          m = p ? ` {${p}}` : '',
          g = f.renderChildren(
            u.content || [],
            `

`
          );
        return `:::${c}${m}

${g}

:::`;
      },
    };
  }
  function QC(t) {
    if (!t.trim()) return {};
    let e = {},
      n = /(\w+)=(?:"([^"]*)"|'([^']*)')/g,
      r = n.exec(t);
    for (; r !== null; ) {
      let [, o, i, s] = r;
      ((e[o] = i || s), (r = n.exec(t)));
    }
    return e;
  }
  function ZC(t) {
    return Object.entries(t)
      .filter(([, e]) => e != null)
      .map(([e, n]) => `${e}="${n}"`)
      .join(' ');
  }
  function eM(t) {
    let {
        nodeName: e,
        name: n,
        getContent: r,
        parseAttributes: o = QC,
        serializeAttributes: i = ZC,
        defaultAttributes: s = {},
        selfClosing: l = !1,
        allowedAttributes: a,
      } = t,
      c = n || e,
      d = (f) => {
        if (!a) return f;
        let h = {};
        return (
          a.forEach((p) => {
            let m = typeof p == 'string' ? p : p.name,
              g = typeof p == 'string' ? void 0 : p.skipIfDefault;
            if (m in f) {
              let y = f[m];
              if (g !== void 0 && y === g) return;
              h[m] = y;
            }
          }),
          h
        );
      },
      u = c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return {
      parseMarkdown: (f, h) => {
        let p = { ...s, ...f.attributes };
        if (l) return h.createNode(e, p);
        let m = r ? r(f) : f.content || '';
        return m ? h.createNode(e, p, [h.createTextNode(m)]) : h.createNode(e, p, []);
      },
      markdownTokenizer: {
        name: e,
        level: 'inline',
        start(f) {
          let h = l
              ? new RegExp(`\\[${u}\\s*[^\\]]*\\]`)
              : new RegExp(`\\[${u}\\s*[^\\]]*\\][\\s\\S]*?\\[\\/${u}\\]`),
            p = f.match(h),
            m = p?.index;
          return m !== void 0 ? m : -1;
        },
        tokenize(f, h, p) {
          let m = l
              ? new RegExp(`^\\[${u}\\s*([^\\]]*)\\]`)
              : new RegExp(`^\\[${u}\\s*([^\\]]*)\\]([\\s\\S]*?)\\[\\/${u}\\]`),
            g = f.match(m);
          if (!g) return;
          let y = '',
            b = '';
          if (l) {
            let [, M] = g;
            b = M;
          } else {
            let [, M, S] = g;
            ((b = M), (y = S || ''));
          }
          let x = o(b.trim());
          return { type: e, raw: g[0], content: y.trim(), attributes: x };
        },
      },
      renderMarkdown: (f) => {
        let h = '';
        r
          ? (h = r(f))
          : f.content &&
            f.content.length > 0 &&
            (h = f.content
              .filter((y) => y.type === 'text')
              .map((y) => y.text)
              .join(''));
        let p = d(f.attrs || {}),
          m = i(p),
          g = m ? ` ${m}` : '';
        return l ? `[${c}${g}]` : `[${c}${g}]${h}[/${c}]`;
      },
    };
  }
  function Gs(t, e, n) {
    var r, o, i, s;
    let l = t.split(`
`),
      a = [],
      c = '',
      d = 0,
      u = e.baseIndentSize || 2;
    for (; d < l.length; ) {
      let f = l[d],
        h = f.match(e.itemPattern);
      if (!h) {
        if (a.length > 0) break;
        if (f.trim() === '') {
          ((d += 1),
            (c = `${c}${f}
`));
          continue;
        } else return;
      }
      let p = e.extractItemData(h),
        { indentLevel: m, mainContent: g } = p;
      c = `${c}${f}
`;
      let y = [g];
      for (d += 1; d < l.length; ) {
        let S = l[d];
        if (S.trim() === '') {
          let v = l.slice(d + 1).findIndex((V) => V.trim() !== '');
          if (v === -1) break;
          if (
            (((o = (r = l[d + 1 + v].match(/^(\s*)/)) == null ? void 0 : r[1]) == null
              ? void 0
              : o.length) || 0) > m
          ) {
            (y.push(S),
              (c = `${c}${S}
`),
              (d += 1));
            continue;
          } else break;
        }
        if (
          (((s = (i = S.match(/^(\s*)/)) == null ? void 0 : i[1]) == null ? void 0 : s.length) ||
            0) > m
        )
          (y.push(S),
            (c = `${c}${S}
`),
            (d += 1));
        else break;
      }
      let b,
        x = y.slice(1);
      if (x.length > 0) {
        let S = x.map((O) => O.slice(m + u)).join(`
`);
        S.trim() && (e.customNestedParser ? (b = e.customNestedParser(S)) : (b = n.blockTokens(S)));
      }
      let M = e.createToken(p, b);
      a.push(M);
    }
    if (a.length !== 0) return { items: a, raw: c };
  }
  function Qo(t, e, n, r) {
    if (!t || !Array.isArray(t.content)) return '';
    let o = typeof n == 'function' ? n(r) : n,
      [i, ...s] = t.content,
      l = e.renderChildren([i]),
      a = [`${o}${l}`];
    return (
      s &&
        s.length > 0 &&
        s.forEach((c) => {
          let d = e.renderChildren([c]);
          if (d) {
            let u = d
              .split(
                `
`
              )
              .map((f) => (f ? e.indent(f) : '')).join(`
`);
            a.push(u);
          }
        }),
      a.join(`
`)
    );
  }
  function tM(t, e, n = {}) {
    let { state: r } = e,
      { doc: o, tr: i } = r,
      s = t;
    (o.descendants((l, a) => {
      let c = i.mapping.map(a),
        d = i.mapping.map(a) + l.nodeSize,
        u = null;
      if (
        (l.marks.forEach((h) => {
          if (h !== s) return !1;
          u = h;
        }),
        !u)
      )
        return;
      let f = !1;
      if (
        (Object.keys(n).forEach((h) => {
          n[h] !== u.attrs[h] && (f = !0);
        }),
        f)
      ) {
        let h = t.type.create({ ...t.attrs, ...n });
        (i.removeMark(c, d, t.type), i.addMark(c, d, h));
      }
    }),
      i.docChanged && e.view.dispatch(i));
  }
  var z = class $g extends Kd {
    constructor() {
      (super(...arguments), (this.type = 'node'));
    }
    static create(e = {}) {
      let n = typeof e == 'function' ? e() : e;
      return new $g(n);
    }
    configure(e) {
      return super.configure(e);
    }
    extend(e) {
      let n = typeof e == 'function' ? e() : e;
      return super.extend(n);
    }
  };
  function ct(t) {
    return new UC({
      find: t.find,
      handler: ({ state: e, range: n, match: r, pasteEvent: o }) => {
        let i = q(t.getAttributes, void 0, r, o);
        if (i === !1 || i === null) return null;
        let { tr: s } = e,
          l = r[r.length - 1],
          a = r[0],
          c = n.to;
        if (l) {
          let d = a.search(/\S/),
            u = n.from + a.indexOf(l),
            f = u + l.length;
          if (
            js(n.from, n.to, e.doc)
              .filter((p) => p.mark.type.excluded.find((g) => g === t.type && g !== p.mark.type))
              .filter((p) => p.to > u).length
          )
            return null;
          (f < n.to && s.delete(f, n.to),
            u > n.from && s.delete(n.from + d, u),
            (c = n.from + d + l.length),
            s.addMark(n.from + d, c, t.type.create(i || {})),
            s.removeStoredMark(t.type));
        }
      },
    });
  }
  var Vr = (t, e) => {
    if (t === 'slot') return 0;
    if (t instanceof Function) return t(e);
    let { children: n, ...r } = e ?? {};
    if (t === 'svg')
      throw new Error(
        'SVG elements are not supported in the JSX syntax, use the array syntax instead'
      );
    return [t, r, n];
  };
  var nM = /^\s*>\s$/,
    zg = z.create({
      name: 'blockquote',
      addOptions() {
        return { HTMLAttributes: {} };
      },
      content: 'block+',
      group: 'block',
      defining: !0,
      parseHTML() {
        return [{ tag: 'blockquote' }];
      },
      renderHTML({ HTMLAttributes: t }) {
        return Vr('blockquote', { ...L(this.options.HTMLAttributes, t), children: Vr('slot', {}) });
      },
      parseMarkdown: (t, e) => e.createNode('blockquote', void 0, e.parseChildren(t.tokens || [])),
      renderMarkdown: (t, e) => {
        if (!t.content) return '';
        let n = '>',
          r = [];
        return (
          t.content.forEach((o) => {
            let l = e
              .renderChildren([o])
              .split(
                `
`
              )
              .map((a) => (a.trim() === '' ? n : `${n} ${a}`));
            r.push(
              l.join(`
`)
            );
          }),
          r.join(`
${n}
`)
        );
      },
      addCommands() {
        return {
          setBlockquote:
            () =>
            ({ commands: t }) =>
              t.wrapIn(this.name),
          toggleBlockquote:
            () =>
            ({ commands: t }) =>
              t.toggleWrap(this.name),
          unsetBlockquote:
            () =>
            ({ commands: t }) =>
              t.lift(this.name),
        };
      },
      addKeyboardShortcuts() {
        return { 'Mod-Shift-b': () => this.editor.commands.toggleBlockquote() };
      },
      addInputRules() {
        return [Et({ find: nM, type: this.type })];
      },
    });
  var rM = /(?:^|\s)(\*\*(?!\s+\*\*)((?:[^*]+))\*\*(?!\s+\*\*))$/,
    oM = /(?:^|\s)(\*\*(?!\s+\*\*)((?:[^*]+))\*\*(?!\s+\*\*))/g,
    iM = /(?:^|\s)(__(?!\s+__)((?:[^_]+))__(?!\s+__))$/,
    sM = /(?:^|\s)(__(?!\s+__)((?:[^_]+))__(?!\s+__))/g,
    Ug = He.create({
      name: 'bold',
      addOptions() {
        return { HTMLAttributes: {} };
      },
      parseHTML() {
        return [
          { tag: 'strong' },
          { tag: 'b', getAttrs: (t) => t.style.fontWeight !== 'normal' && null },
          { style: 'font-weight=400', clearMark: (t) => t.type.name === this.name },
          { style: 'font-weight', getAttrs: (t) => /^(bold(er)?|[5-9]\d{2,})$/.test(t) && null },
        ];
      },
      renderHTML({ HTMLAttributes: t }) {
        return Vr('strong', { ...L(this.options.HTMLAttributes, t), children: Vr('slot', {}) });
      },
      markdownTokenName: 'strong',
      parseMarkdown: (t, e) => e.applyMark('bold', e.parseInline(t.tokens || [])),
      renderMarkdown: (t, e) => `**${e.renderChildren(t)}**`,
      addCommands() {
        return {
          setBold:
            () =>
            ({ commands: t }) =>
              t.setMark(this.name),
          toggleBold:
            () =>
            ({ commands: t }) =>
              t.toggleMark(this.name),
          unsetBold:
            () =>
            ({ commands: t }) =>
              t.unsetMark(this.name),
        };
      },
      addKeyboardShortcuts() {
        return {
          'Mod-b': () => this.editor.commands.toggleBold(),
          'Mod-B': () => this.editor.commands.toggleBold(),
        };
      },
      addInputRules() {
        return [vt({ find: rM, type: this.type }), vt({ find: iM, type: this.type })];
      },
      addPasteRules() {
        return [ct({ find: oM, type: this.type }), ct({ find: sM, type: this.type })];
      },
    });
  var lM = /(^|[^`])`([^`]+)`(?!`)$/,
    aM = /(^|[^`])`([^`]+)`(?!`)/g,
    Hg = He.create({
      name: 'code',
      addOptions() {
        return { HTMLAttributes: {} };
      },
      excludes: '_',
      code: !0,
      exitable: !0,
      parseHTML() {
        return [{ tag: 'code' }];
      },
      renderHTML({ HTMLAttributes: t }) {
        return ['code', L(this.options.HTMLAttributes, t), 0];
      },
      markdownTokenName: 'codespan',
      parseMarkdown: (t, e) => e.applyMark('code', [{ type: 'text', text: t.text || '' }]),
      renderMarkdown: (t, e) => (t.content ? `\`${e.renderChildren(t.content)}\`` : ''),
      addCommands() {
        return {
          setCode:
            () =>
            ({ commands: t }) =>
              t.setMark(this.name),
          toggleCode:
            () =>
            ({ commands: t }) =>
              t.toggleMark(this.name),
          unsetCode:
            () =>
            ({ commands: t }) =>
              t.unsetMark(this.name),
        };
      },
      addKeyboardShortcuts() {
        return { 'Mod-e': () => this.editor.commands.toggleCode() };
      },
      addInputRules() {
        return [vt({ find: lM, type: this.type })];
      },
      addPasteRules() {
        return [ct({ find: aM, type: this.type })];
      },
    });
  var Jd = 4,
    cM = /^```([a-z]+)?[\s\n]$/,
    dM = /^~~~([a-z]+)?[\s\n]$/,
    Fg = z.create({
      name: 'codeBlock',
      addOptions() {
        return {
          languageClassPrefix: 'language-',
          exitOnTripleEnter: !0,
          exitOnArrowDown: !0,
          defaultLanguage: null,
          enableTabIndentation: !1,
          tabSize: Jd,
          HTMLAttributes: {},
        };
      },
      content: 'text*',
      marks: '',
      group: 'block',
      code: !0,
      defining: !0,
      addAttributes() {
        return {
          language: {
            default: this.options.defaultLanguage,
            parseHTML: (t) => {
              var e;
              let { languageClassPrefix: n } = this.options;
              if (!n) return null;
              let i = [...(((e = t.firstElementChild) == null ? void 0 : e.classList) || [])]
                .filter((s) => s.startsWith(n))
                .map((s) => s.replace(n, ''))[0];
              return i || null;
            },
            rendered: !1,
          },
        };
      },
      parseHTML() {
        return [{ tag: 'pre', preserveWhitespace: 'full' }];
      },
      renderHTML({ node: t, HTMLAttributes: e }) {
        return [
          'pre',
          L(this.options.HTMLAttributes, e),
          [
            'code',
            {
              class: t.attrs.language ? this.options.languageClassPrefix + t.attrs.language : null,
            },
            0,
          ],
        ];
      },
      markdownTokenName: 'code',
      parseMarkdown: (t, e) => {
        var n;
        return ((n = t.raw) == null ? void 0 : n.startsWith('```')) === !1 &&
          t.codeBlockStyle !== 'indented'
          ? []
          : e.createNode(
              'codeBlock',
              { language: t.lang || null },
              t.text ? [e.createTextNode(t.text)] : []
            );
      },
      renderMarkdown: (t, e) => {
        var n;
        let r = '',
          o = ((n = t.attrs) == null ? void 0 : n.language) || '';
        return (
          t.content
            ? (r = [`\`\`\`${o}`, e.renderChildren(t.content), '```'].join(`
`))
            : (r = `\`\`\`${o}

\`\`\``),
          r
        );
      },
      addCommands() {
        return {
          setCodeBlock:
            (t) =>
            ({ commands: e }) =>
              e.setNode(this.name, t),
          toggleCodeBlock:
            (t) =>
            ({ commands: e }) =>
              e.toggleNode(this.name, 'paragraph', t),
        };
      },
      addKeyboardShortcuts() {
        return {
          'Mod-Alt-c': () => this.editor.commands.toggleCodeBlock(),
          Backspace: () => {
            let { empty: t, $anchor: e } = this.editor.state.selection,
              n = e.pos === 1;
            return !t || e.parent.type.name !== this.name
              ? !1
              : n || !e.parent.textContent.length
                ? this.editor.commands.clearNodes()
                : !1;
          },
          Tab: ({ editor: t }) => {
            var e;
            if (!this.options.enableTabIndentation) return !1;
            let n = (e = this.options.tabSize) != null ? e : Jd,
              { state: r } = t,
              { selection: o } = r,
              { $from: i, empty: s } = o;
            if (i.parent.type !== this.type) return !1;
            let l = ' '.repeat(n);
            return s
              ? t.commands.insertContent(l)
              : t.commands.command(({ tr: a }) => {
                  let { from: c, to: d } = o,
                    h = r.doc
                      .textBetween(
                        c,
                        d,
                        `
`,
                        `
`
                      )
                      .split(
                        `
`
                      )
                      .map((p) => l + p).join(`
`);
                  return (a.replaceWith(c, d, r.schema.text(h)), !0);
                });
          },
          'Shift-Tab': ({ editor: t }) => {
            var e;
            if (!this.options.enableTabIndentation) return !1;
            let n = (e = this.options.tabSize) != null ? e : Jd,
              { state: r } = t,
              { selection: o } = r,
              { $from: i, empty: s } = o;
            return i.parent.type !== this.type
              ? !1
              : s
                ? t.commands.command(({ tr: l }) => {
                    var a;
                    let { pos: c } = i,
                      d = i.start(),
                      u = i.end(),
                      h = r.doc.textBetween(
                        d,
                        u,
                        `
`,
                        `
`
                      ).split(`
`),
                      p = 0,
                      m = 0,
                      g = c - d;
                    for (let O = 0; O < h.length; O += 1) {
                      if (m + h[O].length >= g) {
                        p = O;
                        break;
                      }
                      m += h[O].length + 1;
                    }
                    let b = ((a = h[p].match(/^ */)) == null ? void 0 : a[0]) || '',
                      x = Math.min(b.length, n);
                    if (x === 0) return !0;
                    let M = d;
                    for (let O = 0; O < p; O += 1) M += h[O].length + 1;
                    return (
                      l.delete(M, M + x),
                      c - M <= x && l.setSelection(T.create(l.doc, M)),
                      !0
                    );
                  })
                : t.commands.command(({ tr: l }) => {
                    let { from: a, to: c } = o,
                      f = r.doc
                        .textBetween(
                          a,
                          c,
                          `
`,
                          `
`
                        )
                        .split(
                          `
`
                        )
                        .map((h) => {
                          var p;
                          let m = ((p = h.match(/^ */)) == null ? void 0 : p[0]) || '',
                            g = Math.min(m.length, n);
                          return h.slice(g);
                        }).join(`
`);
                    return (l.replaceWith(a, c, r.schema.text(f)), !0);
                  });
          },
          Enter: ({ editor: t }) => {
            if (!this.options.exitOnTripleEnter) return !1;
            let { state: e } = t,
              { selection: n } = e,
              { $from: r, empty: o } = n;
            if (!o || r.parent.type !== this.type) return !1;
            let i = r.parentOffset === r.parent.nodeSize - 2,
              s = r.parent.textContent.endsWith(`

`);
            return !i || !s
              ? !1
              : t
                  .chain()
                  .command(({ tr: l }) => (l.delete(r.pos - 2, r.pos), !0))
                  .exitCode()
                  .run();
          },
          ArrowDown: ({ editor: t }) => {
            if (!this.options.exitOnArrowDown) return !1;
            let { state: e } = t,
              { selection: n, doc: r } = e,
              { $from: o, empty: i } = n;
            if (!i || o.parent.type !== this.type || !(o.parentOffset === o.parent.nodeSize - 2))
              return !1;
            let l = o.after();
            return l === void 0
              ? !1
              : r.nodeAt(l)
                ? t.commands.command(({ tr: c }) => (c.setSelection(D.near(r.resolve(l))), !0))
                : t.commands.exitCode();
          },
        };
      },
      addInputRules() {
        return [
          Xo({ find: cM, type: this.type, getAttributes: (t) => ({ language: t[1] }) }),
          Xo({ find: dM, type: this.type, getAttributes: (t) => ({ language: t[1] }) }),
        ];
      },
      addProseMirrorPlugins() {
        return [
          new E({
            key: new I('codeBlockVSCodeHandler'),
            props: {
              handlePaste: (t, e) => {
                if (!e.clipboardData || this.editor.isActive(this.type.name)) return !1;
                let n = e.clipboardData.getData('text/plain'),
                  r = e.clipboardData.getData('vscode-editor-data'),
                  o = r ? JSON.parse(r) : void 0,
                  i = o?.mode;
                if (!n || !i) return !1;
                let { tr: s, schema: l } = t.state,
                  a = l.text(
                    n.replace(
                      /\r\n?/g,
                      `
`
                    )
                  );
                return (
                  s.replaceSelectionWith(this.type.create({ language: i }, a)),
                  s.selection.$from.parent.type !== this.type &&
                    s.setSelection(T.near(s.doc.resolve(Math.max(0, s.selection.from - 2)))),
                  s.setMeta('paste', !0),
                  t.dispatch(s),
                  !0
                );
              },
            },
          }),
        ];
      },
    });
  var Vg = z.create({
    name: 'doc',
    topNode: !0,
    content: 'block+',
    renderMarkdown: (t, e) =>
      t.content
        ? e.renderChildren(
            t.content,
            `

`
          )
        : '',
  });
  var Wg = z.create({
    name: 'hardBreak',
    markdownTokenName: 'br',
    addOptions() {
      return { keepMarks: !0, HTMLAttributes: {} };
    },
    inline: !0,
    group: 'inline',
    selectable: !1,
    linebreakReplacement: !0,
    parseHTML() {
      return [{ tag: 'br' }];
    },
    renderHTML({ HTMLAttributes: t }) {
      return ['br', L(this.options.HTMLAttributes, t)];
    },
    renderText() {
      return `
`;
    },
    renderMarkdown: () => `  
`,
    parseMarkdown: () => ({ type: 'hardBreak' }),
    addCommands() {
      return {
        setHardBreak:
          () =>
          ({ commands: t, chain: e, state: n, editor: r }) =>
            t.first([
              () => t.exitCode(),
              () =>
                t.command(() => {
                  let { selection: o, storedMarks: i } = n;
                  if (o.$from.parent.type.spec.isolating) return !1;
                  let { keepMarks: s } = this.options,
                    { splittableMarks: l } = r.extensionManager,
                    a = i || (o.$to.parentOffset && o.$from.marks());
                  return e()
                    .insertContent({ type: this.name })
                    .command(({ tr: c, dispatch: d }) => {
                      if (d && a && s) {
                        let u = a.filter((f) => l.includes(f.type.name));
                        c.ensureMarks(u);
                      }
                      return !0;
                    })
                    .run();
                }),
            ]),
      };
    },
    addKeyboardShortcuts() {
      return {
        'Mod-Enter': () => this.editor.commands.setHardBreak(),
        'Shift-Enter': () => this.editor.commands.setHardBreak(),
      };
    },
  });
  var Xs = z.create({
    name: 'heading',
    addOptions() {
      return { levels: [1, 2, 3, 4, 5, 6], HTMLAttributes: {} };
    },
    content: 'inline*',
    group: 'block',
    defining: !0,
    addAttributes() {
      return { level: { default: 1, rendered: !1 } };
    },
    parseHTML() {
      return this.options.levels.map((t) => ({ tag: `h${t}`, attrs: { level: t } }));
    },
    renderHTML({ node: t, HTMLAttributes: e }) {
      return [
        `h${this.options.levels.includes(t.attrs.level) ? t.attrs.level : this.options.levels[0]}`,
        L(this.options.HTMLAttributes, e),
        0,
      ];
    },
    parseMarkdown: (t, e) =>
      e.createNode('heading', { level: t.depth || 1 }, e.parseInline(t.tokens || [])),
    renderMarkdown: (t, e) => {
      var n;
      let r = (n = t.attrs) != null && n.level ? parseInt(t.attrs.level, 10) : 1,
        o = '#'.repeat(r);
      return t.content ? `${o} ${e.renderChildren(t.content)}` : '';
    },
    addCommands() {
      return {
        setHeading:
          (t) =>
          ({ commands: e }) =>
            this.options.levels.includes(t.level) ? e.setNode(this.name, t) : !1,
        toggleHeading:
          (t) =>
          ({ commands: e }) =>
            this.options.levels.includes(t.level) ? e.toggleNode(this.name, 'paragraph', t) : !1,
      };
    },
    addKeyboardShortcuts() {
      return this.options.levels.reduce(
        (t, e) => ({
          ...t,
          [`Mod-Alt-${e}`]: () => this.editor.commands.toggleHeading({ level: e }),
        }),
        {}
      );
    },
    addInputRules() {
      return this.options.levels.map((t) =>
        Xo({
          find: new RegExp(`^(#{${Math.min(...this.options.levels)},${t}})\\s$`),
          type: this.type,
          getAttributes: { level: t },
        })
      );
    },
  });
  var jg = z.create({
    name: 'horizontalRule',
    addOptions() {
      return { HTMLAttributes: {}, nextNodeType: 'paragraph' };
    },
    group: 'block',
    parseHTML() {
      return [{ tag: 'hr' }];
    },
    renderHTML({ HTMLAttributes: t }) {
      return ['hr', L(this.options.HTMLAttributes, t)];
    },
    markdownTokenName: 'hr',
    parseMarkdown: (t, e) => e.createNode('horizontalRule'),
    renderMarkdown: () => '---',
    addCommands() {
      return {
        setHorizontalRule:
          () =>
          ({ chain: t, state: e }) => {
            if (!_g(e, e.schema.nodes[this.name])) return !1;
            let { selection: n } = e,
              { $to: r } = n,
              o = t();
            return (
              Ks(n)
                ? o.insertContentAt(r.pos, { type: this.name })
                : o.insertContent({ type: this.name }),
              o
                .command(({ state: i, tr: s, dispatch: l }) => {
                  if (l) {
                    let { $to: a } = s.selection,
                      c = a.end();
                    if (a.nodeAfter)
                      a.nodeAfter.isTextblock
                        ? s.setSelection(T.create(s.doc, a.pos + 1))
                        : a.nodeAfter.isBlock
                          ? s.setSelection(N.create(s.doc, a.pos))
                          : s.setSelection(T.create(s.doc, a.pos));
                    else {
                      let d =
                          i.schema.nodes[this.options.nextNodeType] ||
                          a.parent.type.contentMatch.defaultType,
                        u = d?.create();
                      u && (s.insert(c, u), s.setSelection(T.create(s.doc, c + 1)));
                    }
                    s.scrollIntoView();
                  }
                  return !0;
                })
                .run()
            );
          },
      };
    },
    addInputRules() {
      return [Pg({ find: /^(?:---|—-|___\s|\*\*\*\s)$/, type: this.type })];
    },
  });
  var uM = /(?:^|\s)(\*(?!\s+\*)((?:[^*]+))\*(?!\s+\*))$/,
    fM = /(?:^|\s)(\*(?!\s+\*)((?:[^*]+))\*(?!\s+\*))/g,
    hM = /(?:^|\s)(_(?!\s+_)((?:[^_]+))_(?!\s+_))$/,
    pM = /(?:^|\s)(_(?!\s+_)((?:[^_]+))_(?!\s+_))/g,
    Kg = He.create({
      name: 'italic',
      addOptions() {
        return { HTMLAttributes: {} };
      },
      parseHTML() {
        return [
          { tag: 'em' },
          { tag: 'i', getAttrs: (t) => t.style.fontStyle !== 'normal' && null },
          { style: 'font-style=normal', clearMark: (t) => t.type.name === this.name },
          { style: 'font-style=italic' },
        ];
      },
      renderHTML({ HTMLAttributes: t }) {
        return ['em', L(this.options.HTMLAttributes, t), 0];
      },
      addCommands() {
        return {
          setItalic:
            () =>
            ({ commands: t }) =>
              t.setMark(this.name),
          toggleItalic:
            () =>
            ({ commands: t }) =>
              t.toggleMark(this.name),
          unsetItalic:
            () =>
            ({ commands: t }) =>
              t.unsetMark(this.name),
        };
      },
      markdownTokenName: 'em',
      parseMarkdown: (t, e) => e.applyMark('italic', e.parseInline(t.tokens || [])),
      renderMarkdown: (t, e) => `*${e.renderChildren(t)}*`,
      addKeyboardShortcuts() {
        return {
          'Mod-i': () => this.editor.commands.toggleItalic(),
          'Mod-I': () => this.editor.commands.toggleItalic(),
        };
      },
      addInputRules() {
        return [vt({ find: uM, type: this.type }), vt({ find: hM, type: this.type })];
      },
      addPasteRules() {
        return [ct({ find: fM, type: this.type }), ct({ find: pM, type: this.type })];
      },
    });
  var mM =
      'aaa1rp3bb0ott3vie4c1le2ogado5udhabi7c0ademy5centure6ountant0s9o1tor4d0s1ult4e0g1ro2tna4f0l1rica5g0akhan5ency5i0g1rbus3force5tel5kdn3l0ibaba4pay4lfinanz6state5y2sace3tom5m0azon4ericanexpress7family11x2fam3ica3sterdam8nalytics7droid5quan4z2o0l2partments8p0le4q0uarelle8r0ab1mco4chi3my2pa2t0e3s0da2ia2sociates9t0hleta5torney7u0ction5di0ble3o3spost5thor3o0s4w0s2x0a2z0ure5ba0by2idu3namex4d1k2r0celona5laycard4s5efoot5gains6seball5ketball8uhaus5yern5b0c1t1va3cg1n2d1e0ats2uty4er2rlin4st0buy5t2f1g1h0arti5i0ble3d1ke2ng0o3o1z2j1lack0friday9ockbuster8g1omberg7ue3m0s1w2n0pparibas9o0ats3ehringer8fa2m1nd2o0k0ing5sch2tik2on4t1utique6x2r0adesco6idgestone9oadway5ker3ther5ussels7s1t1uild0ers6siness6y1zz3v1w1y1z0h3ca0b1fe2l0l1vinklein9m0era3p2non3petown5ital0one8r0avan4ds2e0er0s4s2sa1e1h1ino4t0ering5holic7ba1n1re3c1d1enter4o1rn3f0a1d2g1h0anel2nel4rity4se2t2eap3intai5ristmas6ome4urch5i0priani6rcle4sco3tadel4i0c2y3k1l0aims4eaning6ick2nic1que6othing5ud3ub0med6m1n1o0ach3des3ffee4llege4ogne5m0mbank4unity6pany2re3uter5sec4ndos3struction8ulting7tact3ractors9oking4l1p2rsica5untry4pon0s4rses6pa2r0edit0card4union9icket5own3s1uise0s6u0isinella9v1w1x1y0mru3ou3z2dad1nce3ta1e1ing3sun4y2clk3ds2e0al0er2s3gree4livery5l1oitte5ta3mocrat6ntal2ist5si0gn4v2hl2iamonds6et2gital5rect0ory7scount3ver5h2y2j1k1m1np2o0cs1tor4g1mains5t1wnload7rive4tv2ubai3nlop4pont4rban5vag2r2z2earth3t2c0o2deka3u0cation8e1g1mail3erck5nergy4gineer0ing9terprises10pson4quipment8r0icsson6ni3s0q1tate5t1u0rovision8s2vents5xchange6pert3osed4ress5traspace10fage2il1rwinds6th3mily4n0s2rm0ers5shion4t3edex3edback6rrari3ero6i0delity5o2lm2nal1nce1ial7re0stone6mdale6sh0ing5t0ness6j1k1lickr3ghts4r2orist4wers5y2m1o0o0d1tball6rd1ex2sale4um3undation8x2r0ee1senius7l1ogans4ntier7tr2ujitsu5n0d2rniture7tbol5yi3ga0l0lery3o1up4me0s3p1rden4y2b0iz3d0n2e0a1nt0ing5orge5f1g0ee3h1i0ft0s3ves2ing5l0ass3e1obal2o4m0ail3bh2o1x2n1odaddy5ld0point6f2o0dyear5g0le4p1t1v2p1q1r0ainger5phics5tis4een3ipe3ocery4up4s1t1u0cci3ge2ide2tars5ru3w1y2hair2mburg5ngout5us3bo2dfc0bank7ealth0care8lp1sinki6re1mes5iphop4samitsu7tachi5v2k0t2m1n1ockey4ldings5iday5medepot5goods5s0ense7nda3rse3spital5t0ing5t0els3mail5use3w2r1sbc3t1u0ghes5yatt3undai7ibm2cbc2e1u2d1e0ee3fm2kano4l1m0amat4db2mo0bilien9n0c1dustries8finiti5o2g1k1stitute6urance4e4t0ernational10uit4vestments10o1piranga7q1r0ish4s0maili5t0anbul7t0au2v3jaguar4va3cb2e0ep2tzt3welry6io2ll2m0p2nj2o0bs1urg4t1y2p0morgan6rs3uegos4niper7kaufen5ddi3e0rryhotels6properties14fh2g1h1i0a1ds2m1ndle4tchen5wi3m1n1oeln3matsu5sher5p0mg2n2r0d1ed3uokgroup8w1y0oto4z2la0caixa5mborghini8er3nd0rover6xess5salle5t0ino3robe5w0yer5b1c1ds2ease3clerc5frak4gal2o2xus4gbt3i0dl2fe0insurance9style7ghting6ke2lly3mited4o2ncoln4k2ve1ing5k1lc1p2oan0s3cker3us3l1ndon4tte1o3ve3pl0financial11r1s1t0d0a3u0ndbeck6xe1ury5v1y2ma0drid4if1son4keup4n0agement7go3p1rket0ing3s4riott5shalls7ttel5ba2c0kinsey7d1e0d0ia3et2lbourne7me1orial6n0u2rckmsd7g1h1iami3crosoft7l1ni1t2t0subishi9k1l0b1s2m0a2n1o0bi0le4da2e1i1m1nash3ey2ster5rmon3tgage6scow4to0rcycles9v0ie4p1q1r1s0d2t0n1r2u0seum3ic4v1w1x1y1z2na0b1goya4me2vy3ba2c1e0c1t0bank4flix4work5ustar5w0s2xt0direct7us4f0l2g0o2hk2i0co2ke1on3nja3ssan1y5l1o0kia3rton4w0ruz3tv4p1r0a1w2tt2u1yc2z2obi1server7ffice5kinawa6layan0group9lo3m0ega4ne1g1l0ine5oo2pen3racle3nge4g0anic5igins6saka4tsuka4t2vh3pa0ge2nasonic7ris2s1tners4s1y3y2ccw3e0t2f0izer5g1h0armacy6d1ilips5one2to0graphy6s4ysio5ics1tet2ures6d1n0g1k2oneer5zza4k1l0ace2y0station9umbing5s3m1n0c2ohl2ker3litie5rn2st3r0axi3ess3ime3o0d0uctions8f1gressive8mo2perties3y5tection8u0dential9s1t1ub2w0c2y2qa1pon3uebec3st5racing4dio4e0ad1lestate6tor2y4cipes5d0stone5umbrella9hab3ise0n3t2liance6n0t0als5pair3ort3ublican8st0aurant8view0s5xroth6ich0ardli6oh3l1o1p2o0cks3deo3gers4om3s0vp3u0gby3hr2n2w0e2yukyu6sa0arland6fe0ty4kura4le1on3msclub4ung5ndvik0coromant12ofi4p1rl2s1ve2xo3b0i1s2c0b1haeffler7midt4olarships8ol3ule3warz5ience5ot3d1e0arch3t2cure1ity6ek2lect4ner3rvices6ven3w1x0y3fr2g1h0angrila6rp3ell3ia1ksha5oes2p0ping5uji3w3i0lk2na1gles5te3j1k0i0n2y0pe4l0ing4m0art3ile4n0cf3o0ccer3ial4ftbank4ware6hu2lar2utions7ng1y2y2pa0ce3ort2t3r0l2s1t0ada2ples4r1tebank4farm7c0group6ockholm6rage3e3ream4udio2y3yle4u0cks3pplies3y2ort5rf1gery5zuki5v1watch4iss4x1y0dney4stems6z2tab1ipei4lk2obao4rget4tamotors6r2too4x0i3c0i2d0k2eam2ch0nology8l1masek5nnis4va3f1g1h0d1eater2re6iaa2ckets5enda4ps2res2ol4j0maxx4x2k0maxx5l1m0all4n1o0day3kyo3ols3p1ray3shiba5tal3urs3wn2yota3s3r0ade1ing4ining5vel0ers0insurance16ust3v2t1ube2i1nes3shu4v0s2w1z2ua1bank3s2g1k1nicom3versity8o2ol2ps2s1y1z2va0cations7na1guard7c1e0gas3ntures6risign5m\xF6gensberater2ung14sicherung10t2g1i0ajes4deo3g1king4llas4n1p1rgin4sa1ion4va1o3laanderen9n1odka3lvo3te1ing3o2yage5u2wales2mart4ter4ng0gou5tch0es6eather0channel12bcam3er2site5d0ding5ibo2r3f1hoswho6ien2ki2lliamhill9n0dows4e1ners6me2olterskluwer11odside6rk0s2ld3w2s1tc1f3xbox3erox4ihuan4n2xx2yz3yachts4hoo3maxun5ndex5e1odobashi7ga2kohama6u0tube6t1un3za0ppos4ra3ero3ip2m1one3uerich6w2',
    gM =
      '\u03B5\u03BB1\u03C52\u0431\u04331\u0435\u043B3\u0434\u0435\u0442\u04384\u0435\u044E2\u043A\u0430\u0442\u043E\u043B\u0438\u043A6\u043E\u043C3\u043C\u043A\u04342\u043E\u043D1\u0441\u043A\u0432\u04306\u043E\u043D\u043B\u0430\u0439\u043D5\u0440\u04333\u0440\u0443\u04412\u04442\u0441\u0430\u0439\u04423\u0440\u04313\u0443\u043A\u04403\u049B\u0430\u04373\u0570\u0561\u05753\u05D9\u05E9\u05E8\u05D0\u05DC5\u05E7\u05D5\u05DD3\u0627\u0628\u0648\u0638\u0628\u064A5\u0631\u0627\u0645\u0643\u06485\u0644\u0627\u0631\u062F\u06464\u0628\u062D\u0631\u064A\u06465\u062C\u0632\u0627\u0626\u06315\u0633\u0639\u0648\u062F\u064A\u06296\u0639\u0644\u064A\u0627\u06465\u0645\u063A\u0631\u06285\u0645\u0627\u0631\u0627\u062A5\u06CC\u0631\u0627\u06465\u0628\u0627\u0631\u062A2\u0632\u0627\u06314\u064A\u062A\u06433\u06BE\u0627\u0631\u062A5\u062A\u0648\u0646\u06334\u0633\u0648\u062F\u0627\u06463\u0631\u064A\u06295\u0634\u0628\u0643\u06294\u0639\u0631\u0627\u06422\u06282\u0645\u0627\u06464\u0641\u0644\u0633\u0637\u064A\u06466\u0642\u0637\u06313\u0643\u0627\u062B\u0648\u0644\u064A\u06436\u0648\u06453\u0645\u0635\u06312\u0644\u064A\u0633\u064A\u06275\u0648\u0631\u064A\u062A\u0627\u0646\u064A\u06277\u0642\u06394\u0647\u0645\u0631\u0627\u06475\u067E\u0627\u06A9\u0633\u062A\u0627\u06467\u0680\u0627\u0631\u062A4\u0915\u0949\u092E3\u0928\u0947\u091F3\u092D\u093E\u0930\u09240\u092E\u094D3\u094B\u09245\u0938\u0902\u0917\u0920\u09285\u09AC\u09BE\u0982\u09B2\u09BE5\u09AD\u09BE\u09B0\u09A42\u09F0\u09A44\u0A2D\u0A3E\u0A30\u0A244\u0AAD\u0ABE\u0AB0\u0AA44\u0B2D\u0B3E\u0B30\u0B244\u0B87\u0BA8\u0BCD\u0BA4\u0BBF\u0BAF\u0BBE6\u0BB2\u0B99\u0BCD\u0B95\u0BC86\u0B9A\u0BBF\u0B99\u0BCD\u0B95\u0BAA\u0BCD\u0BAA\u0BC2\u0BB0\u0BCD11\u0C2D\u0C3E\u0C30\u0C24\u0C4D5\u0CAD\u0CBE\u0CB0\u0CA44\u0D2D\u0D3E\u0D30\u0D24\u0D025\u0DBD\u0D82\u0D9A\u0DCF4\u0E04\u0E2D\u0E213\u0E44\u0E17\u0E223\u0EA5\u0EB2\u0EA73\u10D2\u10D42\u307F\u3093\u306A3\u30A2\u30DE\u30BE\u30F34\u30AF\u30E9\u30A6\u30C94\u30B0\u30FC\u30B0\u30EB4\u30B3\u30E02\u30B9\u30C8\u30A23\u30BB\u30FC\u30EB3\u30D5\u30A1\u30C3\u30B7\u30E7\u30F36\u30DD\u30A4\u30F3\u30C84\u4E16\u754C2\u4E2D\u4FE11\u56FD1\u570B1\u6587\u7F513\u4E9A\u9A6C\u900A3\u4F01\u4E1A2\u4F5B\u5C712\u4FE1\u606F2\u5065\u5EB72\u516B\u53662\u516C\u53F81\u76CA2\u53F0\u6E7E1\u70632\u5546\u57CE1\u5E971\u68072\u5609\u91CC0\u5927\u9152\u5E975\u5728\u7EBF2\u5927\u62FF2\u5929\u4E3B\u65593\u5A31\u4E502\u5BB6\u96FB2\u5E7F\u4E1C2\u5FAE\u535A2\u6148\u55842\u6211\u7231\u4F603\u624B\u673A2\u62DB\u80582\u653F\u52A11\u5E9C2\u65B0\u52A0\u57612\u95FB2\u65F6\u5C1A2\u66F8\u7C4D2\u673A\u67842\u6DE1\u9A6C\u95213\u6E38\u620F2\u6FB3\u95802\u70B9\u770B2\u79FB\u52A82\u7EC4\u7EC7\u673A\u67844\u7F51\u57401\u5E971\u7AD91\u7EDC2\u8054\u901A2\u8C37\u6B4C2\u8D2D\u72692\u901A\u8CA92\u96C6\u56E22\u96FB\u8A0A\u76C8\u79D14\u98DE\u5229\u6D663\u98DF\u54C12\u9910\u53852\u9999\u683C\u91CC\u62C93\u6E2F2\uB2F7\uB1371\uCEF42\uC0BC\uC1312\uD55C\uAD6D2',
    nu = 'numeric',
    ru = 'ascii',
    ou = 'alpha',
    ti = 'asciinumeric',
    ei = 'alphanumeric',
    iu = 'domain',
    Zg = 'emoji',
    yM = 'scheme',
    bM = 'slashscheme',
    Gd = 'whitespace';
  function wM(t, e) {
    return (t in e || (e[t] = []), e[t]);
  }
  function nr(t, e, n) {
    (e[nu] && ((e[ti] = !0), (e[ei] = !0)),
      e[ru] && ((e[ti] = !0), (e[ou] = !0)),
      e[ti] && (e[ei] = !0),
      e[ou] && (e[ei] = !0),
      e[ei] && (e[iu] = !0),
      e[Zg] && (e[iu] = !0));
    for (let r in e) {
      let o = wM(r, n);
      o.indexOf(t) < 0 && o.push(t);
    }
  }
  function xM(t, e) {
    let n = {};
    for (let r in e) e[r].indexOf(t) >= 0 && (n[r] = !0);
    return n;
  }
  function qe(t = null) {
    ((this.j = {}), (this.jr = []), (this.jd = null), (this.t = t));
  }
  qe.groups = {};
  qe.prototype = {
    accepts() {
      return !!this.t;
    },
    go(t) {
      let e = this,
        n = e.j[t];
      if (n) return n;
      for (let r = 0; r < e.jr.length; r++) {
        let o = e.jr[r][0],
          i = e.jr[r][1];
        if (i && o.test(t)) return i;
      }
      return e.jd;
    },
    has(t, e = !1) {
      return e ? t in this.j : !!this.go(t);
    },
    ta(t, e, n, r) {
      for (let o = 0; o < t.length; o++) this.tt(t[o], e, n, r);
    },
    tr(t, e, n, r) {
      r = r || qe.groups;
      let o;
      return (
        e && e.j ? (o = e) : ((o = new qe(e)), n && r && nr(e, n, r)),
        this.jr.push([t, o]),
        o
      );
    },
    ts(t, e, n, r) {
      let o = this,
        i = t.length;
      if (!i) return o;
      for (let s = 0; s < i - 1; s++) o = o.tt(t[s]);
      return o.tt(t[i - 1], e, n, r);
    },
    tt(t, e, n, r) {
      r = r || qe.groups;
      let o = this;
      if (e && e.j) return ((o.j[t] = e), e);
      let i = e,
        s,
        l = o.go(t);
      if (
        (l
          ? ((s = new qe()),
            Object.assign(s.j, l.j),
            s.jr.push.apply(s.jr, l.jr),
            (s.jd = l.jd),
            (s.t = l.t))
          : (s = new qe()),
        i)
      ) {
        if (r)
          if (s.t && typeof s.t == 'string') {
            let a = Object.assign(xM(s.t, r), n);
            nr(i, a, r);
          } else n && nr(i, n, r);
        s.t = i;
      }
      return ((o.j[t] = s), s);
    },
  };
  var U = (t, e, n, r, o) => t.ta(e, n, r, o),
    oe = (t, e, n, r, o) => t.tr(e, n, r, o),
    qg = (t, e, n, r, o) => t.ts(e, n, r, o),
    k = (t, e, n, r, o) => t.tt(e, n, r, o),
    tn = 'WORD',
    su = 'UWORD',
    ey = 'ASCIINUMERICAL',
    ty = 'ALPHANUMERICAL',
    li = 'LOCALHOST',
    lu = 'TLD',
    au = 'UTLD',
    tl = 'SCHEME',
    Wr = 'SLASH_SCHEME',
    du = 'NUM',
    cu = 'WS',
    uu = 'NL',
    ni = 'OPENBRACE',
    ri = 'CLOSEBRACE',
    nl = 'OPENBRACKET',
    rl = 'CLOSEBRACKET',
    ol = 'OPENPAREN',
    il = 'CLOSEPAREN',
    sl = 'OPENANGLEBRACKET',
    ll = 'CLOSEANGLEBRACKET',
    al = 'FULLWIDTHLEFTPAREN',
    cl = 'FULLWIDTHRIGHTPAREN',
    dl = 'LEFTCORNERBRACKET',
    ul = 'RIGHTCORNERBRACKET',
    fl = 'LEFTWHITECORNERBRACKET',
    hl = 'RIGHTWHITECORNERBRACKET',
    pl = 'FULLWIDTHLESSTHAN',
    ml = 'FULLWIDTHGREATERTHAN',
    gl = 'AMPERSAND',
    yl = 'APOSTROPHE',
    bl = 'ASTERISK',
    Mn = 'AT',
    wl = 'BACKSLASH',
    xl = 'BACKTICK',
    kl = 'CARET',
    Tn = 'COLON',
    fu = 'COMMA',
    Sl = 'DOLLAR',
    At = 'DOT',
    Cl = 'EQUALS',
    hu = 'EXCLAMATION',
    ut = 'HYPHEN',
    oi = 'PERCENT',
    Ml = 'PIPE',
    Tl = 'PLUS',
    vl = 'POUND',
    ii = 'QUERY',
    pu = 'QUOTE',
    ny = 'FULLWIDTHMIDDLEDOT',
    mu = 'SEMI',
    Nt = 'SLASH',
    si = 'TILDE',
    El = 'UNDERSCORE',
    ry = 'EMOJI',
    Al = 'SYM',
    oy = Object.freeze({
      __proto__: null,
      ALPHANUMERICAL: ty,
      AMPERSAND: gl,
      APOSTROPHE: yl,
      ASCIINUMERICAL: ey,
      ASTERISK: bl,
      AT: Mn,
      BACKSLASH: wl,
      BACKTICK: xl,
      CARET: kl,
      CLOSEANGLEBRACKET: ll,
      CLOSEBRACE: ri,
      CLOSEBRACKET: rl,
      CLOSEPAREN: il,
      COLON: Tn,
      COMMA: fu,
      DOLLAR: Sl,
      DOT: At,
      EMOJI: ry,
      EQUALS: Cl,
      EXCLAMATION: hu,
      FULLWIDTHGREATERTHAN: ml,
      FULLWIDTHLEFTPAREN: al,
      FULLWIDTHLESSTHAN: pl,
      FULLWIDTHMIDDLEDOT: ny,
      FULLWIDTHRIGHTPAREN: cl,
      HYPHEN: ut,
      LEFTCORNERBRACKET: dl,
      LEFTWHITECORNERBRACKET: fl,
      LOCALHOST: li,
      NL: uu,
      NUM: du,
      OPENANGLEBRACKET: sl,
      OPENBRACE: ni,
      OPENBRACKET: nl,
      OPENPAREN: ol,
      PERCENT: oi,
      PIPE: Ml,
      PLUS: Tl,
      POUND: vl,
      QUERY: ii,
      QUOTE: pu,
      RIGHTCORNERBRACKET: ul,
      RIGHTWHITECORNERBRACKET: hl,
      SCHEME: tl,
      SEMI: mu,
      SLASH: Nt,
      SLASH_SCHEME: Wr,
      SYM: Al,
      TILDE: si,
      TLD: lu,
      UNDERSCORE: El,
      UTLD: au,
      UWORD: su,
      WORD: tn,
      WS: cu,
    }),
    Zt = /[a-z]/,
    Zo = new RegExp('\\p{L}', 'u'),
    Xd = new RegExp('\\p{Emoji}', 'u');
  var en = /\d/,
    Qd = /\s/;
  var Yg = '\r',
    Zd = `
`,
    kM = '\uFE0F',
    SM = '\u200D',
    eu = '\uFFFC',
    Qs = null,
    Zs = null;
  function CM(t = []) {
    let e = {};
    qe.groups = e;
    let n = new qe();
    (Qs == null && (Qs = Jg(mM)),
      Zs == null && (Zs = Jg(gM)),
      k(n, "'", yl),
      k(n, '{', ni),
      k(n, '}', ri),
      k(n, '[', nl),
      k(n, ']', rl),
      k(n, '(', ol),
      k(n, ')', il),
      k(n, '<', sl),
      k(n, '>', ll),
      k(n, '\uFF08', al),
      k(n, '\uFF09', cl),
      k(n, '\u300C', dl),
      k(n, '\u300D', ul),
      k(n, '\u300E', fl),
      k(n, '\u300F', hl),
      k(n, '\uFF1C', pl),
      k(n, '\uFF1E', ml),
      k(n, '&', gl),
      k(n, '*', bl),
      k(n, '@', Mn),
      k(n, '`', xl),
      k(n, '^', kl),
      k(n, ':', Tn),
      k(n, ',', fu),
      k(n, '$', Sl),
      k(n, '.', At),
      k(n, '=', Cl),
      k(n, '!', hu),
      k(n, '-', ut),
      k(n, '%', oi),
      k(n, '|', Ml),
      k(n, '+', Tl),
      k(n, '#', vl),
      k(n, '?', ii),
      k(n, '"', pu),
      k(n, '/', Nt),
      k(n, ';', mu),
      k(n, '~', si),
      k(n, '_', El),
      k(n, '\\', wl),
      k(n, '\u30FB', ny));
    let r = oe(n, en, du, { [nu]: !0 });
    oe(r, en, r);
    let o = oe(r, Zt, ey, { [ti]: !0 }),
      i = oe(r, Zo, ty, { [ei]: !0 }),
      s = oe(n, Zt, tn, { [ru]: !0 });
    (oe(s, en, o), oe(s, Zt, s), oe(o, en, o), oe(o, Zt, o));
    let l = oe(n, Zo, su, { [ou]: !0 });
    (oe(l, Zt), oe(l, en, i), oe(l, Zo, l), oe(i, en, i), oe(i, Zt), oe(i, Zo, i));
    let a = k(n, Zd, uu, { [Gd]: !0 }),
      c = k(n, Yg, cu, { [Gd]: !0 }),
      d = oe(n, Qd, cu, { [Gd]: !0 });
    (k(n, eu, d),
      k(c, Zd, a),
      k(c, eu, d),
      oe(c, Qd, d),
      k(d, Yg),
      k(d, Zd),
      oe(d, Qd, d),
      k(d, eu, d));
    let u = oe(n, Xd, ry, { [Zg]: !0 });
    (k(u, '#'), oe(u, Xd, u), k(u, kM, u));
    let f = k(u, SM);
    (k(f, '#'), oe(f, Xd, u));
    let h = [
        [Zt, s],
        [en, o],
      ],
      p = [
        [Zt, null],
        [Zo, l],
        [en, i],
      ];
    for (let m = 0; m < Qs.length; m++) Cn(n, Qs[m], lu, tn, h);
    for (let m = 0; m < Zs.length; m++) Cn(n, Zs[m], au, su, p);
    (nr(lu, { tld: !0, ascii: !0 }, e),
      nr(au, { utld: !0, alpha: !0 }, e),
      Cn(n, 'file', tl, tn, h),
      Cn(n, 'mailto', tl, tn, h),
      Cn(n, 'http', Wr, tn, h),
      Cn(n, 'https', Wr, tn, h),
      Cn(n, 'ftp', Wr, tn, h),
      Cn(n, 'ftps', Wr, tn, h),
      nr(tl, { scheme: !0, ascii: !0 }, e),
      nr(Wr, { slashscheme: !0, ascii: !0 }, e),
      (t = t.sort((m, g) => (m[0] > g[0] ? 1 : -1))));
    for (let m = 0; m < t.length; m++) {
      let g = t[m][0],
        b = t[m][1] ? { [yM]: !0 } : { [bM]: !0 };
      (g.indexOf('-') >= 0
        ? (b[iu] = !0)
        : Zt.test(g)
          ? en.test(g)
            ? (b[ti] = !0)
            : (b[ru] = !0)
          : (b[nu] = !0),
        qg(n, g, g, b));
    }
    return (
      qg(n, 'localhost', li, { ascii: !0 }),
      (n.jd = new qe(Al)),
      { start: n, tokens: Object.assign({ groups: e }, oy) }
    );
  }
  function iy(t, e) {
    let n = MM(e.replace(/[A-Z]/g, (l) => l.toLowerCase())),
      r = n.length,
      o = [],
      i = 0,
      s = 0;
    for (; s < r; ) {
      let l = t,
        a = null,
        c = 0,
        d = null,
        u = -1,
        f = -1;
      for (; s < r && (a = l.go(n[s])); )
        ((l = a),
          l.accepts() ? ((u = 0), (f = 0), (d = l)) : u >= 0 && ((u += n[s].length), f++),
          (c += n[s].length),
          (i += n[s].length),
          s++);
      ((i -= u), (s -= f), (c -= u), o.push({ t: d.t, v: e.slice(i - c, i), s: i - c, e: i }));
    }
    return o;
  }
  function MM(t) {
    let e = [],
      n = t.length,
      r = 0;
    for (; r < n; ) {
      let o = t.charCodeAt(r),
        i,
        s =
          o < 55296 || o > 56319 || r + 1 === n || (i = t.charCodeAt(r + 1)) < 56320 || i > 57343
            ? t[r]
            : t.slice(r, r + 2);
      (e.push(s), (r += s.length));
    }
    return e;
  }
  function Cn(t, e, n, r, o) {
    let i,
      s = e.length;
    for (let l = 0; l < s - 1; l++) {
      let a = e[l];
      (t.j[a] ? (i = t.j[a]) : ((i = new qe(r)), (i.jr = o.slice()), (t.j[a] = i)), (t = i));
    }
    return ((i = new qe(n)), (i.jr = o.slice()), (t.j[e[s - 1]] = i), i);
  }
  function Jg(t) {
    let e = [],
      n = [],
      r = 0,
      o = '0123456789';
    for (; r < t.length; ) {
      let i = 0;
      for (; o.indexOf(t[r + i]) >= 0; ) i++;
      if (i > 0) {
        e.push(n.join(''));
        for (let s = parseInt(t.substring(r, r + i), 10); s > 0; s--) n.pop();
        r += i;
      } else (n.push(t[r]), r++);
    }
    return e;
  }
  var ai = {
    defaultProtocol: 'http',
    events: null,
    format: Gg,
    formatHref: Gg,
    nl2br: !1,
    tagName: 'a',
    target: null,
    rel: null,
    validate: !0,
    truncate: 1 / 0,
    className: null,
    attributes: null,
    ignoreTags: [],
    render: null,
  };
  function gu(t, e = null) {
    let n = Object.assign({}, ai);
    t && (n = Object.assign(n, t instanceof gu ? t.o : t));
    let r = n.ignoreTags,
      o = [];
    for (let i = 0; i < r.length; i++) o.push(r[i].toUpperCase());
    ((this.o = n), e && (this.defaultRender = e), (this.ignoreTags = o));
  }
  gu.prototype = {
    o: ai,
    ignoreTags: [],
    defaultRender(t) {
      return t;
    },
    check(t) {
      return this.get('validate', t.toString(), t);
    },
    get(t, e, n) {
      let r = e != null,
        o = this.o[t];
      return (
        o &&
        (typeof o == 'object'
          ? ((o = n.t in o ? o[n.t] : ai[t]), typeof o == 'function' && r && (o = o(e, n)))
          : typeof o == 'function' && r && (o = o(e, n.t, n)),
        o)
      );
    },
    getObj(t, e, n) {
      let r = this.o[t];
      return (typeof r == 'function' && e != null && (r = r(e, n.t, n)), r);
    },
    render(t) {
      let e = t.render(this);
      return (this.get('render', null, t) || this.defaultRender)(e, t.t, t);
    },
  };
  function Gg(t) {
    return t;
  }
  function sy(t, e) {
    ((this.t = 'token'), (this.v = t), (this.tk = e));
  }
  sy.prototype = {
    isLink: !1,
    toString() {
      return this.v;
    },
    toHref(t) {
      return this.toString();
    },
    toFormattedString(t) {
      let e = this.toString(),
        n = t.get('truncate', e, this),
        r = t.get('format', e, this);
      return n && r.length > n ? r.substring(0, n) + '\u2026' : r;
    },
    toFormattedHref(t) {
      return t.get('formatHref', this.toHref(t.get('defaultProtocol')), this);
    },
    startIndex() {
      return this.tk[0].s;
    },
    endIndex() {
      return this.tk[this.tk.length - 1].e;
    },
    toObject(t = ai.defaultProtocol) {
      return {
        type: this.t,
        value: this.toString(),
        isLink: this.isLink,
        href: this.toHref(t),
        start: this.startIndex(),
        end: this.endIndex(),
      };
    },
    toFormattedObject(t) {
      return {
        type: this.t,
        value: this.toFormattedString(t),
        isLink: this.isLink,
        href: this.toFormattedHref(t),
        start: this.startIndex(),
        end: this.endIndex(),
      };
    },
    validate(t) {
      return t.get('validate', this.toString(), this);
    },
    render(t) {
      let e = this,
        n = this.toHref(t.get('defaultProtocol')),
        r = t.get('formatHref', n, this),
        o = t.get('tagName', n, e),
        i = this.toFormattedString(t),
        s = {},
        l = t.get('className', n, e),
        a = t.get('target', n, e),
        c = t.get('rel', n, e),
        d = t.getObj('attributes', n, e),
        u = t.getObj('events', n, e);
      return (
        (s.href = r),
        l && (s.class = l),
        a && (s.target = a),
        c && (s.rel = c),
        d && Object.assign(s, d),
        { tagName: o, attributes: s, content: i, eventListeners: u }
      );
    },
  };
  function Nl(t, e) {
    class n extends sy {
      constructor(o, i) {
        (super(o, i), (this.t = t));
      }
    }
    for (let r in e) n.prototype[r] = e[r];
    return ((n.t = t), n);
  }
  var Xg = Nl('email', {
      isLink: !0,
      toHref() {
        return 'mailto:' + this.toString();
      },
    }),
    Qg = Nl('text'),
    TM = Nl('nl'),
    el = Nl('url', {
      isLink: !0,
      toHref(t = ai.defaultProtocol) {
        return this.hasProtocol() ? this.v : `${t}://${this.v}`;
      },
      hasProtocol() {
        let t = this.tk;
        return t.length >= 2 && t[0].t !== li && t[1].t === Tn;
      },
    });
  var dt = (t) => new qe(t);
  function vM({ groups: t }) {
    let e = t.domain.concat([
        gl,
        bl,
        Mn,
        wl,
        xl,
        kl,
        Sl,
        Cl,
        ut,
        du,
        oi,
        Ml,
        Tl,
        vl,
        Nt,
        Al,
        si,
        El,
      ]),
      n = [
        yl,
        Tn,
        fu,
        At,
        hu,
        oi,
        ii,
        pu,
        mu,
        sl,
        ll,
        ni,
        ri,
        rl,
        nl,
        ol,
        il,
        al,
        cl,
        dl,
        ul,
        fl,
        hl,
        pl,
        ml,
      ],
      r = [gl, yl, bl, wl, xl, kl, Sl, Cl, ut, ni, ri, oi, Ml, Tl, vl, ii, Nt, Al, si, El],
      o = dt(),
      i = k(o, si);
    (U(i, r, i), U(i, t.domain, i));
    let s = dt(),
      l = dt(),
      a = dt();
    (U(o, t.domain, s), U(o, t.scheme, l), U(o, t.slashscheme, a), U(s, r, i), U(s, t.domain, s));
    let c = k(s, Mn);
    (k(i, Mn, c), k(l, Mn, c), k(a, Mn, c));
    let d = k(i, At);
    (U(d, r, i), U(d, t.domain, i));
    let u = dt();
    (U(c, t.domain, u), U(u, t.domain, u));
    let f = k(u, At);
    U(f, t.domain, u);
    let h = dt(Xg);
    (U(f, t.tld, h), U(f, t.utld, h), k(c, li, h));
    let p = k(u, ut);
    (k(p, ut, p), U(p, t.domain, u), U(h, t.domain, u), k(h, At, f), k(h, ut, p));
    let m = k(h, Tn);
    U(m, t.numeric, Xg);
    let g = k(s, ut),
      y = k(s, At);
    (k(g, ut, g), U(g, t.domain, s), U(y, r, i), U(y, t.domain, s));
    let b = dt(el);
    (U(y, t.tld, b),
      U(y, t.utld, b),
      U(b, t.domain, s),
      U(b, r, i),
      k(b, At, y),
      k(b, ut, g),
      k(b, Mn, c));
    let x = k(b, Tn),
      M = dt(el);
    U(x, t.numeric, M);
    let S = dt(el),
      O = dt();
    (U(S, e, S), U(S, n, O), U(O, e, S), U(O, n, O), k(b, Nt, S), k(M, Nt, S));
    let v = k(l, Tn),
      P = k(a, Tn),
      _ = k(P, Nt),
      V = k(_, Nt);
    (U(l, t.domain, s),
      k(l, At, y),
      k(l, ut, g),
      U(a, t.domain, s),
      k(a, At, y),
      k(a, ut, g),
      U(v, t.domain, S),
      k(v, Nt, S),
      k(v, ii, S),
      U(V, t.domain, S),
      U(V, e, S),
      k(V, Nt, S));
    let pe = [
      [ni, ri],
      [nl, rl],
      [ol, il],
      [sl, ll],
      [al, cl],
      [dl, ul],
      [fl, hl],
      [pl, ml],
    ];
    for (let We = 0; We < pe.length; We++) {
      let [Ft, $e] = pe[We],
        ye = k(S, Ft);
      (k(O, Ft, ye), k(ye, $e, S));
      let rt = dt(el);
      U(ye, e, rt);
      let kt = dt();
      (U(ye, n),
        U(rt, e, rt),
        U(rt, n, kt),
        U(kt, e, rt),
        U(kt, n, kt),
        k(rt, $e, S),
        k(kt, $e, S));
    }
    return (k(o, li, b), k(o, uu, TM), { start: o, tokens: oy });
  }
  function EM(t, e, n) {
    let r = n.length,
      o = 0,
      i = [],
      s = [];
    for (; o < r; ) {
      let l = t,
        a = null,
        c = null,
        d = 0,
        u = null,
        f = -1;
      for (; o < r && !(a = l.go(n[o].t)); ) s.push(n[o++]);
      for (; o < r && (c = a || l.go(n[o].t)); )
        ((a = null), (l = c), l.accepts() ? ((f = 0), (u = l)) : f >= 0 && f++, o++, d++);
      if (f < 0) ((o -= d), o < r && (s.push(n[o]), o++));
      else {
        (s.length > 0 && (i.push(tu(Qg, e, s)), (s = [])), (o -= f), (d -= f));
        let h = u.t,
          p = n.slice(o - d, o);
        i.push(tu(h, e, p));
      }
    }
    return (s.length > 0 && i.push(tu(Qg, e, s)), i);
  }
  function tu(t, e, n) {
    let r = n[0].s,
      o = n[n.length - 1].e,
      i = e.slice(r, o);
    return new t(i, n);
  }
  var AM = (typeof console < 'u' && console && console.warn) || (() => {}),
    NM =
      'until manual call of linkify.init(). Register all schemes and plugins before invoking linkify the first time.',
    Z = {
      scanner: null,
      parser: null,
      tokenQueue: [],
      pluginQueue: [],
      customSchemes: [],
      initialized: !1,
    };
  function ly() {
    return (
      (qe.groups = {}),
      (Z.scanner = null),
      (Z.parser = null),
      (Z.tokenQueue = []),
      (Z.pluginQueue = []),
      (Z.customSchemes = []),
      (Z.initialized = !1),
      Z
    );
  }
  function yu(t, e = !1) {
    if (
      (Z.initialized &&
        AM(`linkifyjs: already initialized - will not register custom scheme "${t}" ${NM}`),
      !/^[0-9a-z]+(-[0-9a-z]+)*$/.test(t))
    )
      throw new Error(`linkifyjs: incorrect scheme format.
1. Must only contain digits, lowercase ASCII letters or "-"
2. Cannot start or end with "-"
3. "-" cannot repeat`);
    Z.customSchemes.push([t, e]);
  }
  function IM() {
    Z.scanner = CM(Z.customSchemes);
    for (let t = 0; t < Z.tokenQueue.length; t++) Z.tokenQueue[t][1]({ scanner: Z.scanner });
    Z.parser = vM(Z.scanner.tokens);
    for (let t = 0; t < Z.pluginQueue.length; t++)
      Z.pluginQueue[t][1]({ scanner: Z.scanner, parser: Z.parser });
    return ((Z.initialized = !0), Z);
  }
  function Il(t) {
    return (Z.initialized || IM(), EM(Z.parser.start, t, iy(Z.scanner.start, t)));
  }
  Il.scan = iy;
  function Ol(t, e = null, n = null) {
    if (e && typeof e == 'object') {
      if (n) throw Error(`linkifyjs: Invalid link type ${e}; must be a string`);
      ((n = e), (e = null));
    }
    let r = new gu(n),
      o = Il(t),
      i = [];
    for (let s = 0; s < o.length; s++) {
      let l = o[s];
      l.isLink && (!e || l.t === e) && r.check(l) && i.push(l.toFormattedObject(r));
    }
    return i;
  }
  var bu = '[\0- \xA0\u1680\u180E\u2000-\u2029\u205F\u3000]',
    OM = new RegExp(bu),
    DM = new RegExp(`${bu}$`),
    RM = new RegExp(bu, 'g');
  function LM(t) {
    return t.length === 1
      ? t[0].isLink
      : t.length === 3 && t[1].isLink
        ? ['()', '[]'].includes(t[0].value + t[2].value)
        : !1;
  }
  function PM(t) {
    return new E({
      key: new I('autolink'),
      appendTransaction: (e, n, r) => {
        let o = e.some((c) => c.docChanged) && !n.doc.eq(r.doc),
          i = e.some((c) => c.getMeta('preventAutolink'));
        if (!o || i) return;
        let { tr: s } = r,
          l = $d(n.doc, [...e]);
        if (
          (Wd(l).forEach(({ newRange: c }) => {
            let d = dg(r.doc, c, (h) => h.isTextblock),
              u,
              f;
            if (d.length > 1)
              ((u = d[0]), (f = r.doc.textBetween(u.pos, u.pos + u.node.nodeSize, void 0, ' ')));
            else if (d.length) {
              let h = r.doc.textBetween(c.from, c.to, ' ', ' ');
              if (!DM.test(h)) return;
              ((u = d[0]), (f = r.doc.textBetween(u.pos, c.to, void 0, ' ')));
            }
            if (u && f) {
              let h = f.split(OM).filter(Boolean);
              if (h.length <= 0) return !1;
              let p = h[h.length - 1],
                m = u.pos + f.lastIndexOf(p);
              if (!p) return !1;
              let g = Il(p).map((y) => y.toObject(t.defaultProtocol));
              if (!LM(g)) return !1;
              g.filter((y) => y.isLink)
                .map((y) => ({ ...y, from: m + y.start + 1, to: m + y.end + 1 }))
                .filter((y) =>
                  r.schema.marks.code ? !r.doc.rangeHasMark(y.from, y.to, r.schema.marks.code) : !0
                )
                .filter((y) => t.validate(y.value))
                .filter((y) => t.shouldAutoLink(y.value))
                .forEach((y) => {
                  js(y.from, y.to, r.doc).some((b) => b.mark.type === t.type) ||
                    s.addMark(y.from, y.to, t.type.create({ href: y.href }));
                });
            }
          }),
          !!s.steps.length)
        )
          return s;
      },
    });
  }
  function _M(t) {
    return new E({
      key: new I('handleClickLink'),
      props: {
        handleClick: (e, n, r) => {
          var o, i;
          if (r.button !== 0 || !e.editable) return !1;
          let s = !1;
          if (
            (t.enableClickSelection && (s = t.editor.commands.extendMarkRange(t.type.name)),
            t.openOnClick)
          ) {
            let l = null;
            if (r.target instanceof HTMLAnchorElement) l = r.target;
            else {
              let u = r.target,
                f = [];
              for (; u.nodeName !== 'DIV'; ) (f.push(u), (u = u.parentNode));
              l = f.find((h) => h.nodeName === 'A');
            }
            if (!l) return s;
            let a = Vd(e.state, t.type.name),
              c = (o = l?.href) != null ? o : a.href,
              d = (i = l?.target) != null ? i : a.target;
            l && c && (window.open(c, d), (s = !0));
          }
          return s;
        },
      },
    });
  }
  function BM(t) {
    return new E({
      key: new I('handlePasteLink'),
      props: {
        handlePaste: (e, n, r) => {
          let { shouldAutoLink: o } = t,
            { state: i } = e,
            { selection: s } = i,
            { empty: l } = s;
          if (l) return !1;
          let a = '';
          r.content.forEach((d) => {
            a += d.textContent;
          });
          let c = Ol(a, { defaultProtocol: t.defaultProtocol }).find(
            (d) => d.isLink && d.value === a
          );
          return !a || !c || (o !== void 0 && !o(c.href))
            ? !1
            : t.editor.commands.setMark(t.type, { href: c.href });
        },
      },
    });
  }
  function rr(t, e) {
    let n = ['http', 'https', 'ftp', 'ftps', 'mailto', 'tel', 'callto', 'sms', 'cid', 'xmpp'];
    return (
      e &&
        e.forEach((r) => {
          let o = typeof r == 'string' ? r : r.scheme;
          o && n.push(o);
        }),
      !t ||
        t
          .replace(RM, '')
          .match(new RegExp(`^(?:(?:${n.join('|')}):|[^a-z]|[a-z0-9+.-]+(?:[^a-z+.-:]|$))`, 'i'))
    );
  }
  var Dl = He.create({
    name: 'link',
    priority: 1e3,
    keepOnSplit: !1,
    exitable: !0,
    onCreate() {
      (this.options.validate &&
        !this.options.shouldAutoLink &&
        ((this.options.shouldAutoLink = this.options.validate),
        console.warn(
          'The `validate` option is deprecated. Rename to the `shouldAutoLink` option instead.'
        )),
        this.options.protocols.forEach((t) => {
          if (typeof t == 'string') {
            yu(t);
            return;
          }
          yu(t.scheme, t.optionalSlashes);
        }));
    },
    onDestroy() {
      ly();
    },
    inclusive() {
      return this.options.autolink;
    },
    addOptions() {
      return {
        openOnClick: !0,
        enableClickSelection: !1,
        linkOnPaste: !0,
        autolink: !0,
        protocols: [],
        defaultProtocol: 'http',
        HTMLAttributes: { target: '_blank', rel: 'noopener noreferrer nofollow', class: null },
        isAllowedUri: (t, e) => !!rr(t, e.protocols),
        validate: (t) => !!t,
        shouldAutoLink: (t) => !!t,
      };
    },
    addAttributes() {
      return {
        href: {
          default: null,
          parseHTML(t) {
            return t.getAttribute('href');
          },
        },
        target: { default: this.options.HTMLAttributes.target },
        rel: { default: this.options.HTMLAttributes.rel },
        class: { default: this.options.HTMLAttributes.class },
      };
    },
    parseHTML() {
      return [
        {
          tag: 'a[href]',
          getAttrs: (t) => {
            let e = t.getAttribute('href');
            return !e ||
              !this.options.isAllowedUri(e, {
                defaultValidate: (n) => !!rr(n, this.options.protocols),
                protocols: this.options.protocols,
                defaultProtocol: this.options.defaultProtocol,
              })
              ? !1
              : null;
          },
        },
      ];
    },
    renderHTML({ HTMLAttributes: t }) {
      return this.options.isAllowedUri(t.href, {
        defaultValidate: (e) => !!rr(e, this.options.protocols),
        protocols: this.options.protocols,
        defaultProtocol: this.options.defaultProtocol,
      })
        ? ['a', L(this.options.HTMLAttributes, t), 0]
        : ['a', L(this.options.HTMLAttributes, { ...t, href: '' }), 0];
    },
    markdownTokenName: 'link',
    parseMarkdown: (t, e) =>
      e.applyMark('link', e.parseInline(t.tokens || []), { href: t.href, title: t.title || null }),
    renderMarkdown: (t, e) => {
      var n;
      let r = ((n = t.attrs) == null ? void 0 : n.href) || '';
      return `[${e.renderChildren(t)}](${r})`;
    },
    addCommands() {
      return {
        setLink:
          (t) =>
          ({ chain: e }) => {
            let { href: n } = t;
            return this.options.isAllowedUri(n, {
              defaultValidate: (r) => !!rr(r, this.options.protocols),
              protocols: this.options.protocols,
              defaultProtocol: this.options.defaultProtocol,
            })
              ? e().setMark(this.name, t).setMeta('preventAutolink', !0).run()
              : !1;
          },
        toggleLink:
          (t) =>
          ({ chain: e }) => {
            let { href: n } = t || {};
            return n &&
              !this.options.isAllowedUri(n, {
                defaultValidate: (r) => !!rr(r, this.options.protocols),
                protocols: this.options.protocols,
                defaultProtocol: this.options.defaultProtocol,
              })
              ? !1
              : e()
                  .toggleMark(this.name, t, { extendEmptyMarkRange: !0 })
                  .setMeta('preventAutolink', !0)
                  .run();
          },
        unsetLink:
          () =>
          ({ chain: t }) =>
            t()
              .unsetMark(this.name, { extendEmptyMarkRange: !0 })
              .setMeta('preventAutolink', !0)
              .run(),
      };
    },
    addPasteRules() {
      return [
        ct({
          find: (t) => {
            let e = [];
            if (t) {
              let { protocols: n, defaultProtocol: r } = this.options,
                o = Ol(t).filter(
                  (i) =>
                    i.isLink &&
                    this.options.isAllowedUri(i.value, {
                      defaultValidate: (s) => !!rr(s, n),
                      protocols: n,
                      defaultProtocol: r,
                    })
                );
              o.length &&
                o.forEach((i) => {
                  this.options.shouldAutoLink(i.value) &&
                    e.push({ text: i.value, data: { href: i.href }, index: i.start });
                });
            }
            return e;
          },
          type: this.type,
          getAttributes: (t) => {
            var e;
            return { href: (e = t.data) == null ? void 0 : e.href };
          },
        }),
      ];
    },
    addProseMirrorPlugins() {
      let t = [],
        { protocols: e, defaultProtocol: n } = this.options;
      return (
        this.options.autolink &&
          t.push(
            PM({
              type: this.type,
              defaultProtocol: this.options.defaultProtocol,
              validate: (r) =>
                this.options.isAllowedUri(r, {
                  defaultValidate: (o) => !!rr(o, e),
                  protocols: e,
                  defaultProtocol: n,
                }),
              shouldAutoLink: this.options.shouldAutoLink,
            })
          ),
        t.push(
          _M({
            type: this.type,
            editor: this.editor,
            openOnClick:
              this.options.openOnClick === 'whenNotEditable' ? !0 : this.options.openOnClick,
            enableClickSelection: this.options.enableClickSelection,
          })
        ),
        this.options.linkOnPaste &&
          t.push(
            BM({
              editor: this.editor,
              defaultProtocol: this.options.defaultProtocol,
              type: this.type,
              shouldAutoLink: this.options.shouldAutoLink,
            })
          ),
        t
      );
    },
  });
  var $M = Object.defineProperty,
    zM = (t, e) => {
      for (var n in e) $M(t, n, { get: e[n], enumerable: !0 });
    },
    UM = 'listItem',
    ay = 'textStyle',
    cy = /^\s*([-+*])\s$/,
    ku = z.create({
      name: 'bulletList',
      addOptions() {
        return { itemTypeName: 'listItem', HTMLAttributes: {}, keepMarks: !1, keepAttributes: !1 };
      },
      group: 'block list',
      content() {
        return `${this.options.itemTypeName}+`;
      },
      parseHTML() {
        return [{ tag: 'ul' }];
      },
      renderHTML({ HTMLAttributes: t }) {
        return ['ul', L(this.options.HTMLAttributes, t), 0];
      },
      markdownTokenName: 'list',
      parseMarkdown: (t, e) =>
        t.type !== 'list' || t.ordered
          ? []
          : { type: 'bulletList', content: t.items ? e.parseChildren(t.items) : [] },
      renderMarkdown: (t, e) =>
        t.content
          ? e.renderChildren(
              t.content,
              `
`
            )
          : '',
      markdownOptions: { indentsContent: !0 },
      addCommands() {
        return {
          toggleBulletList:
            () =>
            ({ commands: t, chain: e }) =>
              this.options.keepAttributes
                ? e()
                    .toggleList(this.name, this.options.itemTypeName, this.options.keepMarks)
                    .updateAttributes(UM, this.editor.getAttributes(ay))
                    .run()
                : t.toggleList(this.name, this.options.itemTypeName, this.options.keepMarks),
        };
      },
      addKeyboardShortcuts() {
        return { 'Mod-Shift-8': () => this.editor.commands.toggleBulletList() };
      },
      addInputRules() {
        let t = Et({ find: cy, type: this.type });
        return (
          (this.options.keepMarks || this.options.keepAttributes) &&
            (t = Et({
              find: cy,
              type: this.type,
              keepMarks: this.options.keepMarks,
              keepAttributes: this.options.keepAttributes,
              getAttributes: () => this.editor.getAttributes(ay),
              editor: this.editor,
            })),
          [t]
        );
      },
    }),
    Su = z.create({
      name: 'listItem',
      addOptions() {
        return {
          HTMLAttributes: {},
          bulletListTypeName: 'bulletList',
          orderedListTypeName: 'orderedList',
        };
      },
      content: 'paragraph block*',
      defining: !0,
      parseHTML() {
        return [{ tag: 'li' }];
      },
      renderHTML({ HTMLAttributes: t }) {
        return ['li', L(this.options.HTMLAttributes, t), 0];
      },
      markdownTokenName: 'list_item',
      parseMarkdown: (t, e) => {
        if (t.type !== 'list_item') return [];
        let n = [];
        if (t.tokens && t.tokens.length > 0)
          if (t.tokens.some((o) => o.type === 'paragraph')) n = e.parseChildren(t.tokens);
          else {
            let o = t.tokens[0];
            if (o && o.type === 'text' && o.tokens && o.tokens.length > 0) {
              if (
                ((n = [{ type: 'paragraph', content: e.parseInline(o.tokens) }]),
                t.tokens.length > 1)
              ) {
                let s = t.tokens.slice(1),
                  l = e.parseChildren(s);
                n.push(...l);
              }
            } else n = e.parseChildren(t.tokens);
          }
        return (
          n.length === 0 && (n = [{ type: 'paragraph', content: [] }]),
          { type: 'listItem', content: n }
        );
      },
      renderMarkdown: (t, e, n) =>
        Qo(
          t,
          e,
          (r) =>
            r.parentType === 'bulletList'
              ? '- '
              : r.parentType === 'orderedList'
                ? `${r.index + 1}. `
                : '- ',
          n
        ),
      addKeyboardShortcuts() {
        return {
          Enter: () => this.editor.commands.splitListItem(this.name),
          Tab: () => this.editor.commands.sinkListItem(this.name),
          'Shift-Tab': () => this.editor.commands.liftListItem(this.name),
        };
      },
    }),
    HM = {};
  zM(HM, {
    findListItemPos: () => ci,
    getNextListDepth: () => Cu,
    handleBackspace: () => wu,
    handleDelete: () => xu,
    hasListBefore: () => hy,
    hasListItemAfter: () => FM,
    hasListItemBefore: () => py,
    listItemHasSubList: () => my,
    nextListIsDeeper: () => gy,
    nextListIsHigher: () => yy,
  });
  var ci = (t, e) => {
      let { $from: n } = e.selection,
        r = re(t, e.schema),
        o = null,
        i = n.depth,
        s = n.pos,
        l = null;
      for (; i > 0 && l === null; )
        ((o = n.node(i)), o.type === r ? (l = i) : ((i -= 1), (s -= 1)));
      return l === null ? null : { $pos: e.doc.resolve(s), depth: l };
    },
    Cu = (t, e) => {
      let n = ci(t, e);
      if (!n) return !1;
      let [, r] = gg(e, t, n.$pos.pos + 4);
      return r;
    },
    hy = (t, e, n) => {
      let { $anchor: r } = t.selection,
        o = Math.max(0, r.pos - 2),
        i = t.doc.resolve(o).node();
      return !(!i || !n.includes(i.type.name));
    },
    py = (t, e) => {
      var n;
      let { $anchor: r } = e.selection,
        o = e.doc.resolve(r.pos - 2);
      return !(o.index() === 0 || ((n = o.nodeBefore) == null ? void 0 : n.type.name) !== t);
    },
    my = (t, e, n) => {
      if (!n) return !1;
      let r = re(t, e.schema),
        o = !1;
      return (
        n.descendants((i) => {
          i.type === r && (o = !0);
        }),
        o
      );
    },
    wu = (t, e, n) => {
      if (t.commands.undoInputRule()) return !0;
      if (t.state.selection.from !== t.state.selection.to) return !1;
      if (!Tt(t.state, e) && hy(t.state, e, n)) {
        let { $anchor: l } = t.state.selection,
          a = t.state.doc.resolve(l.before() - 1),
          c = [];
        a.node().descendants((f, h) => {
          f.type.name === e && c.push({ node: f, pos: h });
        });
        let d = c.at(-1);
        if (!d) return !1;
        let u = t.state.doc.resolve(a.start() + d.pos + 1);
        return t
          .chain()
          .cut({ from: l.start() - 1, to: l.end() + 1 }, u.end())
          .joinForward()
          .run();
      }
      if (!Tt(t.state, e) || !bg(t.state)) return !1;
      let r = ci(e, t.state);
      if (!r) return !1;
      let i = t.state.doc.resolve(r.$pos.pos - 2).node(r.depth),
        s = my(e, t.state, i);
      return py(e, t.state) && !s ? t.commands.joinItemBackward() : t.chain().liftListItem(e).run();
    },
    gy = (t, e) => {
      let n = Cu(t, e),
        r = ci(t, e);
      return !r || !n ? !1 : n > r.depth;
    },
    yy = (t, e) => {
      let n = Cu(t, e),
        r = ci(t, e);
      return !r || !n ? !1 : n < r.depth;
    },
    xu = (t, e) => {
      if (!Tt(t.state, e) || !yg(t.state, e)) return !1;
      let { selection: n } = t.state,
        { $from: r, $to: o } = n;
      return !n.empty && r.sameParent(o)
        ? !1
        : gy(e, t.state)
          ? t
              .chain()
              .focus(t.state.selection.from + 4)
              .lift(e)
              .joinBackward()
              .run()
          : yy(e, t.state)
            ? t.chain().joinForward().joinBackward().run()
            : t.commands.joinItemForward();
    },
    FM = (t, e) => {
      var n;
      let { $anchor: r } = e.selection,
        o = e.doc.resolve(r.pos - r.parentOffset - 2);
      return !(
        o.index() === o.parent.childCount - 1 ||
        ((n = o.nodeAfter) == null ? void 0 : n.type.name) !== t
      );
    },
    Mu = B.create({
      name: 'listKeymap',
      addOptions() {
        return {
          listTypes: [
            { itemName: 'listItem', wrapperNames: ['bulletList', 'orderedList'] },
            { itemName: 'taskItem', wrapperNames: ['taskList'] },
          ],
        };
      },
      addKeyboardShortcuts() {
        return {
          Delete: ({ editor: t }) => {
            let e = !1;
            return (
              this.options.listTypes.forEach(({ itemName: n }) => {
                t.state.schema.nodes[n] !== void 0 && xu(t, n) && (e = !0);
              }),
              e
            );
          },
          'Mod-Delete': ({ editor: t }) => {
            let e = !1;
            return (
              this.options.listTypes.forEach(({ itemName: n }) => {
                t.state.schema.nodes[n] !== void 0 && xu(t, n) && (e = !0);
              }),
              e
            );
          },
          Backspace: ({ editor: t }) => {
            let e = !1;
            return (
              this.options.listTypes.forEach(({ itemName: n, wrapperNames: r }) => {
                t.state.schema.nodes[n] !== void 0 && wu(t, n, r) && (e = !0);
              }),
              e
            );
          },
          'Mod-Backspace': ({ editor: t }) => {
            let e = !1;
            return (
              this.options.listTypes.forEach(({ itemName: n, wrapperNames: r }) => {
                t.state.schema.nodes[n] !== void 0 && wu(t, n, r) && (e = !0);
              }),
              e
            );
          },
        };
      },
    }),
    dy = /^(\s*)(\d+)\.\s+(.*)$/,
    VM = /^\s/;
  function WM(t) {
    let e = [],
      n = 0,
      r = 0;
    for (; n < t.length; ) {
      let o = t[n],
        i = o.match(dy);
      if (!i) break;
      let [, s, l, a] = i,
        c = s.length,
        d = a,
        u = n + 1,
        f = [o];
      for (; u < t.length; ) {
        let h = t[u];
        if (h.match(dy)) break;
        if (h.trim() === '')
          (f.push(h),
            (d += `
`),
            (u += 1));
        else if (h.match(VM))
          (f.push(h),
            (d += `
${h.slice(c + 2)}`),
            (u += 1));
        else break;
      }
      (e.push({
        indent: c,
        number: parseInt(l, 10),
        content: d.trim(),
        raw: f.join(`
`),
      }),
        (r = u),
        (n = u));
    }
    return [e, r];
  }
  function by(t, e, n) {
    var r;
    let o = [],
      i = 0;
    for (; i < t.length; ) {
      let s = t[i];
      if (s.indent === e) {
        let l = s.content.split(`
`),
          a = ((r = l[0]) == null ? void 0 : r.trim()) || '',
          c = [];
        a && c.push({ type: 'paragraph', raw: a, tokens: n.inlineTokens(a) });
        let d = l
          .slice(1)
          .join(
            `
`
          )
          .trim();
        if (d) {
          let h = n.blockTokens(d);
          c.push(...h);
        }
        let u = i + 1,
          f = [];
        for (; u < t.length && t[u].indent > e; ) (f.push(t[u]), (u += 1));
        if (f.length > 0) {
          let h = Math.min(...f.map((m) => m.indent)),
            p = by(f, h, n);
          c.push({
            type: 'list',
            ordered: !0,
            start: f[0].number,
            items: p,
            raw: f.map((m) => m.raw).join(`
`),
          });
        }
        (o.push({ type: 'list_item', raw: s.raw, tokens: c }), (i = u));
      } else i += 1;
    }
    return o;
  }
  function jM(t, e) {
    return t.map((n) => {
      if (n.type !== 'list_item') return e.parseChildren([n])[0];
      let r = [];
      return (
        n.tokens &&
          n.tokens.length > 0 &&
          n.tokens.forEach((o) => {
            if (
              o.type === 'paragraph' ||
              o.type === 'list' ||
              o.type === 'blockquote' ||
              o.type === 'code'
            )
              r.push(...e.parseChildren([o]));
            else if (o.type === 'text' && o.tokens) {
              let i = e.parseChildren([o]);
              r.push({ type: 'paragraph', content: i });
            } else {
              let i = e.parseChildren([o]);
              i.length > 0 && r.push(...i);
            }
          }),
        { type: 'listItem', content: r }
      );
    });
  }
  var KM = 'listItem',
    uy = 'textStyle',
    fy = /^(\d+)\.\s$/,
    Tu = z.create({
      name: 'orderedList',
      addOptions() {
        return { itemTypeName: 'listItem', HTMLAttributes: {}, keepMarks: !1, keepAttributes: !1 };
      },
      group: 'block list',
      content() {
        return `${this.options.itemTypeName}+`;
      },
      addAttributes() {
        return {
          start: {
            default: 1,
            parseHTML: (t) =>
              t.hasAttribute('start') ? parseInt(t.getAttribute('start') || '', 10) : 1,
          },
          type: { default: null, parseHTML: (t) => t.getAttribute('type') },
        };
      },
      parseHTML() {
        return [{ tag: 'ol' }];
      },
      renderHTML({ HTMLAttributes: t }) {
        let { start: e, ...n } = t;
        return e === 1
          ? ['ol', L(this.options.HTMLAttributes, n), 0]
          : ['ol', L(this.options.HTMLAttributes, t), 0];
      },
      markdownTokenName: 'list',
      parseMarkdown: (t, e) => {
        if (t.type !== 'list' || !t.ordered) return [];
        let n = t.start || 1,
          r = t.items ? jM(t.items, e) : [];
        return n !== 1
          ? { type: 'orderedList', attrs: { start: n }, content: r }
          : { type: 'orderedList', content: r };
      },
      renderMarkdown: (t, e) =>
        t.content
          ? e.renderChildren(
              t.content,
              `
`
            )
          : '',
      markdownTokenizer: {
        name: 'orderedList',
        level: 'block',
        start: (t) => {
          let e = t.match(/^(\s*)(\d+)\.\s+/),
            n = e?.index;
          return n !== void 0 ? n : -1;
        },
        tokenize: (t, e, n) => {
          var r;
          let o = t.split(`
`),
            [i, s] = WM(o);
          if (i.length === 0) return;
          let l = by(i, 0, n);
          return l.length === 0
            ? void 0
            : {
                type: 'list',
                ordered: !0,
                start: ((r = i[0]) == null ? void 0 : r.number) || 1,
                items: l,
                raw: o.slice(0, s).join(`
`),
              };
        },
      },
      markdownOptions: { indentsContent: !0 },
      addCommands() {
        return {
          toggleOrderedList:
            () =>
            ({ commands: t, chain: e }) =>
              this.options.keepAttributes
                ? e()
                    .toggleList(this.name, this.options.itemTypeName, this.options.keepMarks)
                    .updateAttributes(KM, this.editor.getAttributes(uy))
                    .run()
                : t.toggleList(this.name, this.options.itemTypeName, this.options.keepMarks),
        };
      },
      addKeyboardShortcuts() {
        return { 'Mod-Shift-7': () => this.editor.commands.toggleOrderedList() };
      },
      addInputRules() {
        let t = Et({
          find: fy,
          type: this.type,
          getAttributes: (e) => ({ start: +e[1] }),
          joinPredicate: (e, n) => n.childCount + n.attrs.start === +e[1],
        });
        return (
          (this.options.keepMarks || this.options.keepAttributes) &&
            (t = Et({
              find: fy,
              type: this.type,
              keepMarks: this.options.keepMarks,
              keepAttributes: this.options.keepAttributes,
              getAttributes: (e) => ({ start: +e[1], ...this.editor.getAttributes(uy) }),
              joinPredicate: (e, n) => n.childCount + n.attrs.start === +e[1],
              editor: this.editor,
            })),
          [t]
        );
      },
    }),
    qM = /^\s*(\[([( |x])?\])\s$/,
    YM = z.create({
      name: 'taskItem',
      addOptions() {
        return { nested: !1, HTMLAttributes: {}, taskListTypeName: 'taskList', a11y: void 0 };
      },
      content() {
        return this.options.nested ? 'paragraph block*' : 'paragraph+';
      },
      defining: !0,
      addAttributes() {
        return {
          checked: {
            default: !1,
            keepOnSplit: !1,
            parseHTML: (t) => {
              let e = t.getAttribute('data-checked');
              return e === '' || e === 'true';
            },
            renderHTML: (t) => ({ 'data-checked': t.checked }),
          },
        };
      },
      parseHTML() {
        return [{ tag: `li[data-type="${this.name}"]`, priority: 51 }];
      },
      renderHTML({ node: t, HTMLAttributes: e }) {
        return [
          'li',
          L(this.options.HTMLAttributes, e, { 'data-type': this.name }),
          [
            'label',
            ['input', { type: 'checkbox', checked: t.attrs.checked ? 'checked' : null }],
            ['span'],
          ],
          ['div', 0],
        ];
      },
      parseMarkdown: (t, e) => {
        let n = [];
        if (
          (t.tokens && t.tokens.length > 0
            ? n.push(e.createNode('paragraph', {}, e.parseInline(t.tokens)))
            : t.text
              ? n.push(e.createNode('paragraph', {}, [e.createNode('text', { text: t.text })]))
              : n.push(e.createNode('paragraph', {}, [])),
          t.nestedTokens && t.nestedTokens.length > 0)
        ) {
          let r = e.parseChildren(t.nestedTokens);
          n.push(...r);
        }
        return e.createNode('taskItem', { checked: t.checked || !1 }, n);
      },
      renderMarkdown: (t, e) => {
        var n;
        let o = `- [${(n = t.attrs) != null && n.checked ? 'x' : ' '}] `;
        return Qo(t, e, o);
      },
      addKeyboardShortcuts() {
        let t = {
          Enter: () => this.editor.commands.splitListItem(this.name),
          'Shift-Tab': () => this.editor.commands.liftListItem(this.name),
        };
        return this.options.nested
          ? { ...t, Tab: () => this.editor.commands.sinkListItem(this.name) }
          : t;
      },
      addNodeView() {
        return ({ node: t, HTMLAttributes: e, getPos: n, editor: r }) => {
          let o = document.createElement('li'),
            i = document.createElement('label'),
            s = document.createElement('span'),
            l = document.createElement('input'),
            a = document.createElement('div'),
            c = (d) => {
              var u, f;
              l.ariaLabel =
                ((f = (u = this.options.a11y) == null ? void 0 : u.checkboxLabel) == null
                  ? void 0
                  : f.call(u, d, l.checked)) ||
                `Task item checkbox for ${d.textContent || 'empty task item'}`;
            };
          return (
            c(t),
            (i.contentEditable = 'false'),
            (l.type = 'checkbox'),
            l.addEventListener('mousedown', (d) => d.preventDefault()),
            l.addEventListener('change', (d) => {
              if (!r.isEditable && !this.options.onReadOnlyChecked) {
                l.checked = !l.checked;
                return;
              }
              let { checked: u } = d.target;
              (r.isEditable &&
                typeof n == 'function' &&
                r
                  .chain()
                  .focus(void 0, { scrollIntoView: !1 })
                  .command(({ tr: f }) => {
                    let h = n();
                    if (typeof h != 'number') return !1;
                    let p = f.doc.nodeAt(h);
                    return (f.setNodeMarkup(h, void 0, { ...p?.attrs, checked: u }), !0);
                  })
                  .run(),
                !r.isEditable &&
                  this.options.onReadOnlyChecked &&
                  (this.options.onReadOnlyChecked(t, u) || (l.checked = !l.checked)));
            }),
            Object.entries(this.options.HTMLAttributes).forEach(([d, u]) => {
              o.setAttribute(d, u);
            }),
            (o.dataset.checked = t.attrs.checked),
            (l.checked = t.attrs.checked),
            i.append(l, s),
            o.append(i, a),
            Object.entries(e).forEach(([d, u]) => {
              o.setAttribute(d, u);
            }),
            {
              dom: o,
              contentDOM: a,
              update: (d) =>
                d.type !== this.type
                  ? !1
                  : ((o.dataset.checked = d.attrs.checked),
                    (l.checked = d.attrs.checked),
                    c(d),
                    !0),
            }
          );
        };
      },
      addInputRules() {
        return [
          Et({
            find: qM,
            type: this.type,
            getAttributes: (t) => ({ checked: t[t.length - 1] === 'x' }),
          }),
        ];
      },
    }),
    JM = z.create({
      name: 'taskList',
      addOptions() {
        return { itemTypeName: 'taskItem', HTMLAttributes: {} };
      },
      group: 'block list',
      content() {
        return `${this.options.itemTypeName}+`;
      },
      parseHTML() {
        return [{ tag: `ul[data-type="${this.name}"]`, priority: 51 }];
      },
      renderHTML({ HTMLAttributes: t }) {
        return ['ul', L(this.options.HTMLAttributes, t, { 'data-type': this.name }), 0];
      },
      parseMarkdown: (t, e) => e.createNode('taskList', {}, e.parseChildren(t.items || [])),
      renderMarkdown: (t, e) =>
        t.content
          ? e.renderChildren(
              t.content,
              `
`
            )
          : '',
      markdownTokenizer: {
        name: 'taskList',
        level: 'block',
        start(t) {
          var e;
          let n = (e = t.match(/^\s*[-+*]\s+\[([ xX])\]\s+/)) == null ? void 0 : e.index;
          return n !== void 0 ? n : -1;
        },
        tokenize(t, e, n) {
          let r = (i) => {
              let s = Gs(
                i,
                {
                  itemPattern: /^(\s*)([-+*])\s+\[([ xX])\]\s+(.*)$/,
                  extractItemData: (l) => ({
                    indentLevel: l[1].length,
                    mainContent: l[4],
                    checked: l[3].toLowerCase() === 'x',
                  }),
                  createToken: (l, a) => ({
                    type: 'taskItem',
                    raw: '',
                    mainContent: l.mainContent,
                    indentLevel: l.indentLevel,
                    checked: l.checked,
                    text: l.mainContent,
                    tokens: n.inlineTokens(l.mainContent),
                    nestedTokens: a,
                  }),
                  customNestedParser: r,
                },
                n
              );
              return s ? [{ type: 'taskList', raw: s.raw, items: s.items }] : n.blockTokens(i);
            },
            o = Gs(
              t,
              {
                itemPattern: /^(\s*)([-+*])\s+\[([ xX])\]\s+(.*)$/,
                extractItemData: (i) => ({
                  indentLevel: i[1].length,
                  mainContent: i[4],
                  checked: i[3].toLowerCase() === 'x',
                }),
                createToken: (i, s) => ({
                  type: 'taskItem',
                  raw: '',
                  mainContent: i.mainContent,
                  indentLevel: i.indentLevel,
                  checked: i.checked,
                  text: i.mainContent,
                  tokens: n.inlineTokens(i.mainContent),
                  nestedTokens: s,
                }),
                customNestedParser: r,
              },
              n
            );
          if (o) return { type: 'taskList', raw: o.raw, items: o.items };
        },
      },
      markdownOptions: { indentsContent: !0 },
      addCommands() {
        return {
          toggleTaskList:
            () =>
            ({ commands: t }) =>
              t.toggleList(this.name, this.options.itemTypeName),
        };
      },
      addKeyboardShortcuts() {
        return { 'Mod-Shift-9': () => this.editor.commands.toggleTaskList() };
      },
    }),
    UR = B.create({
      name: 'listKit',
      addExtensions() {
        let t = [];
        return (
          this.options.bulletList !== !1 && t.push(ku.configure(this.options.bulletList)),
          this.options.listItem !== !1 && t.push(Su.configure(this.options.listItem)),
          this.options.listKeymap !== !1 && t.push(Mu.configure(this.options.listKeymap)),
          this.options.orderedList !== !1 && t.push(Tu.configure(this.options.orderedList)),
          this.options.taskItem !== !1 && t.push(YM.configure(this.options.taskItem)),
          this.options.taskList !== !1 && t.push(JM.configure(this.options.taskList)),
          t
        );
      },
    });
  var wy = z.create({
    name: 'paragraph',
    priority: 1e3,
    addOptions() {
      return { HTMLAttributes: {} };
    },
    group: 'block',
    content: 'inline*',
    parseHTML() {
      return [{ tag: 'p' }];
    },
    renderHTML({ HTMLAttributes: t }) {
      return ['p', L(this.options.HTMLAttributes, t), 0];
    },
    parseMarkdown: (t, e) => {
      let n = t.tokens || [];
      return n.length === 1 && n[0].type === 'image'
        ? e.parseChildren([n[0]])
        : e.createNode('paragraph', void 0, e.parseInline(n));
    },
    renderMarkdown: (t, e) => (!t || !Array.isArray(t.content) ? '' : e.renderChildren(t.content)),
    addCommands() {
      return {
        setParagraph:
          () =>
          ({ commands: t }) =>
            t.setNode(this.name),
      };
    },
    addKeyboardShortcuts() {
      return { 'Mod-Alt-0': () => this.editor.commands.setParagraph() };
    },
  });
  var GM = /(?:^|\s)(~~(?!\s+~~)((?:[^~]+))~~(?!\s+~~))$/,
    XM = /(?:^|\s)(~~(?!\s+~~)((?:[^~]+))~~(?!\s+~~))/g,
    xy = He.create({
      name: 'strike',
      addOptions() {
        return { HTMLAttributes: {} };
      },
      parseHTML() {
        return [
          { tag: 's' },
          { tag: 'del' },
          { tag: 'strike' },
          {
            style: 'text-decoration',
            consuming: !1,
            getAttrs: (t) => (t.includes('line-through') ? {} : !1),
          },
        ];
      },
      renderHTML({ HTMLAttributes: t }) {
        return ['s', L(this.options.HTMLAttributes, t), 0];
      },
      markdownTokenName: 'del',
      parseMarkdown: (t, e) => e.applyMark('strike', e.parseInline(t.tokens || [])),
      renderMarkdown: (t, e) => `~~${e.renderChildren(t)}~~`,
      addCommands() {
        return {
          setStrike:
            () =>
            ({ commands: t }) =>
              t.setMark(this.name),
          toggleStrike:
            () =>
            ({ commands: t }) =>
              t.toggleMark(this.name),
          unsetStrike:
            () =>
            ({ commands: t }) =>
              t.unsetMark(this.name),
        };
      },
      addKeyboardShortcuts() {
        return { 'Mod-Shift-s': () => this.editor.commands.toggleStrike() };
      },
      addInputRules() {
        return [vt({ find: GM, type: this.type })];
      },
      addPasteRules() {
        return [ct({ find: XM, type: this.type })];
      },
    });
  var ky = z.create({
    name: 'text',
    group: 'inline',
    parseMarkdown: (t) => ({ type: 'text', text: t.text || '' }),
    renderMarkdown: (t) => t.text || '',
  });
  var Rl = He.create({
    name: 'underline',
    addOptions() {
      return { HTMLAttributes: {} };
    },
    parseHTML() {
      return [
        { tag: 'u' },
        {
          style: 'text-decoration',
          consuming: !1,
          getAttrs: (t) => (t.includes('underline') ? {} : !1),
        },
      ];
    },
    renderHTML({ HTMLAttributes: t }) {
      return ['u', L(this.options.HTMLAttributes, t), 0];
    },
    parseMarkdown(t, e) {
      return e.applyMark(this.name || 'underline', e.parseInline(t.tokens || []));
    },
    renderMarkdown(t, e) {
      return `++${e.renderChildren(t)}++`;
    },
    markdownTokenizer: {
      name: 'underline',
      level: 'inline',
      start(t) {
        return t.indexOf('++');
      },
      tokenize(t, e, n) {
        let o = /^(\+\+)([\s\S]+?)(\+\+)/.exec(t);
        if (!o) return;
        let i = o[2].trim();
        return { type: 'underline', raw: o[0], text: i, tokens: n.inlineTokens(i) };
      },
    },
    addCommands() {
      return {
        setUnderline:
          () =>
          ({ commands: t }) =>
            t.setMark(this.name),
        toggleUnderline:
          () =>
          ({ commands: t }) =>
            t.toggleMark(this.name),
        unsetUnderline:
          () =>
          ({ commands: t }) =>
            t.unsetMark(this.name),
      };
    },
    addKeyboardShortcuts() {
      return {
        'Mod-u': () => this.editor.commands.toggleUnderline(),
        'Mod-U': () => this.editor.commands.toggleUnderline(),
      };
    },
  });
  function Sy(t = {}) {
    return new E({
      view(e) {
        return new vu(e, t);
      },
    });
  }
  var vu = class {
    constructor(e, n) {
      var r;
      ((this.editorView = e),
        (this.cursorPos = null),
        (this.element = null),
        (this.timeout = -1),
        (this.width = (r = n.width) !== null && r !== void 0 ? r : 1),
        (this.color = n.color === !1 ? void 0 : n.color || 'black'),
        (this.class = n.class),
        (this.handlers = ['dragover', 'dragend', 'drop', 'dragleave'].map((o) => {
          let i = (s) => {
            this[o](s);
          };
          return (e.dom.addEventListener(o, i), { name: o, handler: i });
        })));
    }
    destroy() {
      this.handlers.forEach(({ name: e, handler: n }) =>
        this.editorView.dom.removeEventListener(e, n)
      );
    }
    update(e, n) {
      this.cursorPos != null &&
        n.doc != e.state.doc &&
        (this.cursorPos > e.state.doc.content.size ? this.setCursor(null) : this.updateOverlay());
    }
    setCursor(e) {
      e != this.cursorPos &&
        ((this.cursorPos = e),
        e == null
          ? (this.element.parentNode.removeChild(this.element), (this.element = null))
          : this.updateOverlay());
    }
    updateOverlay() {
      let e = this.editorView.state.doc.resolve(this.cursorPos),
        n = !e.parent.inlineContent,
        r,
        o = this.editorView.dom,
        i = o.getBoundingClientRect(),
        s = i.width / o.offsetWidth,
        l = i.height / o.offsetHeight;
      if (n) {
        let u = e.nodeBefore,
          f = e.nodeAfter;
        if (u || f) {
          let h = this.editorView.nodeDOM(this.cursorPos - (u ? u.nodeSize : 0));
          if (h) {
            let p = h.getBoundingClientRect(),
              m = u ? p.bottom : p.top;
            u &&
              f &&
              (m = (m + this.editorView.nodeDOM(this.cursorPos).getBoundingClientRect().top) / 2);
            let g = (this.width / 2) * l;
            r = { left: p.left, right: p.right, top: m - g, bottom: m + g };
          }
        }
      }
      if (!r) {
        let u = this.editorView.coordsAtPos(this.cursorPos),
          f = (this.width / 2) * s;
        r = { left: u.left - f, right: u.left + f, top: u.top, bottom: u.bottom };
      }
      let a = this.editorView.dom.offsetParent;
      (this.element ||
        ((this.element = a.appendChild(document.createElement('div'))),
        this.class && (this.element.className = this.class),
        (this.element.style.cssText = 'position: absolute; z-index: 50; pointer-events: none;'),
        this.color && (this.element.style.backgroundColor = this.color)),
        this.element.classList.toggle('prosemirror-dropcursor-block', n),
        this.element.classList.toggle('prosemirror-dropcursor-inline', !n));
      let c, d;
      if (!a || (a == document.body && getComputedStyle(a).position == 'static'))
        ((c = -pageXOffset), (d = -pageYOffset));
      else {
        let u = a.getBoundingClientRect(),
          f = u.width / a.offsetWidth,
          h = u.height / a.offsetHeight;
        ((c = u.left - a.scrollLeft * f), (d = u.top - a.scrollTop * h));
      }
      ((this.element.style.left = (r.left - c) / s + 'px'),
        (this.element.style.top = (r.top - d) / l + 'px'),
        (this.element.style.width = (r.right - r.left) / s + 'px'),
        (this.element.style.height = (r.bottom - r.top) / l + 'px'));
    }
    scheduleRemoval(e) {
      (clearTimeout(this.timeout), (this.timeout = setTimeout(() => this.setCursor(null), e)));
    }
    dragover(e) {
      if (!this.editorView.editable) return;
      let n = this.editorView.posAtCoords({ left: e.clientX, top: e.clientY }),
        r = n && n.inside >= 0 && this.editorView.state.doc.nodeAt(n.inside),
        o = r && r.type.spec.disableDropCursor,
        i = typeof o == 'function' ? o(this.editorView, n, e) : o;
      if (n && !i) {
        let s = n.pos;
        if (this.editorView.dragging && this.editorView.dragging.slice) {
          let l = ms(this.editorView.state.doc, s, this.editorView.dragging.slice);
          l != null && (s = l);
        }
        (this.setCursor(s), this.scheduleRemoval(5e3));
      }
    }
    dragend() {
      this.scheduleRemoval(20);
    }
    drop() {
      this.scheduleRemoval(20);
    }
    dragleave(e) {
      this.editorView.dom.contains(e.relatedTarget) || this.setCursor(null);
    }
  };
  var Re = class t extends D {
    constructor(e) {
      super(e, e);
    }
    map(e, n) {
      let r = e.resolve(n.map(this.head));
      return t.valid(r) ? new t(r) : D.near(r);
    }
    content() {
      return C.empty;
    }
    eq(e) {
      return e instanceof t && e.head == this.head;
    }
    toJSON() {
      return { type: 'gapcursor', pos: this.head };
    }
    static fromJSON(e, n) {
      if (typeof n.pos != 'number') throw new RangeError('Invalid input for GapCursor.fromJSON');
      return new t(e.resolve(n.pos));
    }
    getBookmark() {
      return new Eu(this.anchor);
    }
    static valid(e) {
      let n = e.parent;
      if (n.isTextblock || !QM(e) || !ZM(e)) return !1;
      let r = n.type.spec.allowGapCursor;
      if (r != null) return r;
      let o = n.contentMatchAt(e.index()).defaultType;
      return o && o.isTextblock;
    }
    static findGapCursorFrom(e, n, r = !1) {
      e: for (;;) {
        if (!r && t.valid(e)) return e;
        let o = e.pos,
          i = null;
        for (let s = e.depth; ; s--) {
          let l = e.node(s);
          if (n > 0 ? e.indexAfter(s) < l.childCount : e.index(s) > 0) {
            i = l.child(n > 0 ? e.indexAfter(s) : e.index(s) - 1);
            break;
          } else if (s == 0) return null;
          o += n;
          let a = e.doc.resolve(o);
          if (t.valid(a)) return a;
        }
        for (;;) {
          let s = n > 0 ? i.firstChild : i.lastChild;
          if (!s) {
            if (i.isAtom && !i.isText && !N.isSelectable(i)) {
              ((e = e.doc.resolve(o + i.nodeSize * n)), (r = !1));
              continue e;
            }
            break;
          }
          ((i = s), (o += n));
          let l = e.doc.resolve(o);
          if (t.valid(l)) return l;
        }
        return null;
      }
    }
  };
  Re.prototype.visible = !1;
  Re.findFrom = Re.findGapCursorFrom;
  D.jsonID('gapcursor', Re);
  var Eu = class t {
    constructor(e) {
      this.pos = e;
    }
    map(e) {
      return new t(e.map(this.pos));
    }
    resolve(e) {
      let n = e.resolve(this.pos);
      return Re.valid(n) ? new Re(n) : D.near(n);
    }
  };
  function Cy(t) {
    return t.isAtom || t.spec.isolating || t.spec.createGapCursor;
  }
  function QM(t) {
    for (let e = t.depth; e >= 0; e--) {
      let n = t.index(e),
        r = t.node(e);
      if (n == 0) {
        if (r.type.spec.isolating) return !0;
        continue;
      }
      for (let o = r.child(n - 1); ; o = o.lastChild) {
        if ((o.childCount == 0 && !o.inlineContent) || Cy(o.type)) return !0;
        if (o.inlineContent) return !1;
      }
    }
    return !0;
  }
  function ZM(t) {
    for (let e = t.depth; e >= 0; e--) {
      let n = t.indexAfter(e),
        r = t.node(e);
      if (n == r.childCount) {
        if (r.type.spec.isolating) return !0;
        continue;
      }
      for (let o = r.child(n); ; o = o.firstChild) {
        if ((o.childCount == 0 && !o.inlineContent) || Cy(o.type)) return !0;
        if (o.inlineContent) return !1;
      }
    }
    return !0;
  }
  function My() {
    return new E({
      props: {
        decorations: rT,
        createSelectionBetween(t, e, n) {
          return e.pos == n.pos && Re.valid(n) ? new Re(n) : null;
        },
        handleClick: tT,
        handleKeyDown: eT,
        handleDOMEvents: { beforeinput: nT },
      },
    });
  }
  var eT = Yo({
    ArrowLeft: Ll('horiz', -1),
    ArrowRight: Ll('horiz', 1),
    ArrowUp: Ll('vert', -1),
    ArrowDown: Ll('vert', 1),
  });
  function Ll(t, e) {
    let n = t == 'vert' ? (e > 0 ? 'down' : 'up') : e > 0 ? 'right' : 'left';
    return function (r, o, i) {
      let s = r.selection,
        l = e > 0 ? s.$to : s.$from,
        a = s.empty;
      if (s instanceof T) {
        if (!i.endOfTextblock(n) || l.depth == 0) return !1;
        ((a = !1), (l = r.doc.resolve(e > 0 ? l.after() : l.before())));
      }
      let c = Re.findGapCursorFrom(l, e, a);
      return c ? (o && o(r.tr.setSelection(new Re(c))), !0) : !1;
    };
  }
  function tT(t, e, n) {
    if (!t || !t.editable) return !1;
    let r = t.state.doc.resolve(e);
    if (!Re.valid(r)) return !1;
    let o = t.posAtCoords({ left: n.clientX, top: n.clientY });
    return o && o.inside > -1 && N.isSelectable(t.state.doc.nodeAt(o.inside))
      ? !1
      : (t.dispatch(t.state.tr.setSelection(new Re(r))), !0);
  }
  function nT(t, e) {
    if (e.inputType != 'insertCompositionText' || !(t.state.selection instanceof Re)) return !1;
    let { $from: n } = t.state.selection,
      r = n.parent.contentMatchAt(n.index()).findWrapping(t.state.schema.nodes.text);
    if (!r) return !1;
    let o = w.empty;
    for (let s = r.length - 1; s >= 0; s--) o = w.from(r[s].createAndFill(null, o));
    let i = t.state.tr.replace(n.pos, n.pos, new C(o, 0, 0));
    return (i.setSelection(T.near(i.doc.resolve(n.pos + 1))), t.dispatch(i), !1);
  }
  function rT(t) {
    if (!(t.selection instanceof Re)) return null;
    let e = document.createElement('div');
    return (
      (e.className = 'ProseMirror-gapcursor'),
      W.create(t.doc, [K.widget(t.selection.head, e, { key: 'gapcursor' })])
    );
  }
  var Pl = 200,
    Me = function () {};
  Me.prototype.append = function (e) {
    return e.length
      ? ((e = Me.from(e)),
        (!this.length && e) ||
          (e.length < Pl && this.leafAppend(e)) ||
          (this.length < Pl && e.leafPrepend(this)) ||
          this.appendInner(e))
      : this;
  };
  Me.prototype.prepend = function (e) {
    return e.length ? Me.from(e).append(this) : this;
  };
  Me.prototype.appendInner = function (e) {
    return new oT(this, e);
  };
  Me.prototype.slice = function (e, n) {
    return (
      e === void 0 && (e = 0),
      n === void 0 && (n = this.length),
      e >= n ? Me.empty : this.sliceInner(Math.max(0, e), Math.min(this.length, n))
    );
  };
  Me.prototype.get = function (e) {
    if (!(e < 0 || e >= this.length)) return this.getInner(e);
  };
  Me.prototype.forEach = function (e, n, r) {
    (n === void 0 && (n = 0),
      r === void 0 && (r = this.length),
      n <= r ? this.forEachInner(e, n, r, 0) : this.forEachInvertedInner(e, n, r, 0));
  };
  Me.prototype.map = function (e, n, r) {
    (n === void 0 && (n = 0), r === void 0 && (r = this.length));
    var o = [];
    return (
      this.forEach(
        function (i, s) {
          return o.push(e(i, s));
        },
        n,
        r
      ),
      o
    );
  };
  Me.from = function (e) {
    return e instanceof Me ? e : e && e.length ? new Ty(e) : Me.empty;
  };
  var Ty = (function (t) {
    function e(r) {
      (t.call(this), (this.values = r));
    }
    (t && (e.__proto__ = t),
      (e.prototype = Object.create(t && t.prototype)),
      (e.prototype.constructor = e));
    var n = { length: { configurable: !0 }, depth: { configurable: !0 } };
    return (
      (e.prototype.flatten = function () {
        return this.values;
      }),
      (e.prototype.sliceInner = function (o, i) {
        return o == 0 && i == this.length ? this : new e(this.values.slice(o, i));
      }),
      (e.prototype.getInner = function (o) {
        return this.values[o];
      }),
      (e.prototype.forEachInner = function (o, i, s, l) {
        for (var a = i; a < s; a++) if (o(this.values[a], l + a) === !1) return !1;
      }),
      (e.prototype.forEachInvertedInner = function (o, i, s, l) {
        for (var a = i - 1; a >= s; a--) if (o(this.values[a], l + a) === !1) return !1;
      }),
      (e.prototype.leafAppend = function (o) {
        if (this.length + o.length <= Pl) return new e(this.values.concat(o.flatten()));
      }),
      (e.prototype.leafPrepend = function (o) {
        if (this.length + o.length <= Pl) return new e(o.flatten().concat(this.values));
      }),
      (n.length.get = function () {
        return this.values.length;
      }),
      (n.depth.get = function () {
        return 0;
      }),
      Object.defineProperties(e.prototype, n),
      e
    );
  })(Me);
  Me.empty = new Ty([]);
  var oT = (function (t) {
      function e(n, r) {
        (t.call(this),
          (this.left = n),
          (this.right = r),
          (this.length = n.length + r.length),
          (this.depth = Math.max(n.depth, r.depth) + 1));
      }
      return (
        t && (e.__proto__ = t),
        (e.prototype = Object.create(t && t.prototype)),
        (e.prototype.constructor = e),
        (e.prototype.flatten = function () {
          return this.left.flatten().concat(this.right.flatten());
        }),
        (e.prototype.getInner = function (r) {
          return r < this.left.length ? this.left.get(r) : this.right.get(r - this.left.length);
        }),
        (e.prototype.forEachInner = function (r, o, i, s) {
          var l = this.left.length;
          if (
            (o < l && this.left.forEachInner(r, o, Math.min(i, l), s) === !1) ||
            (i > l &&
              this.right.forEachInner(
                r,
                Math.max(o - l, 0),
                Math.min(this.length, i) - l,
                s + l
              ) === !1)
          )
            return !1;
        }),
        (e.prototype.forEachInvertedInner = function (r, o, i, s) {
          var l = this.left.length;
          if (
            (o > l &&
              this.right.forEachInvertedInner(r, o - l, Math.max(i, l) - l, s + l) === !1) ||
            (i < l && this.left.forEachInvertedInner(r, Math.min(o, l), i, s) === !1)
          )
            return !1;
        }),
        (e.prototype.sliceInner = function (r, o) {
          if (r == 0 && o == this.length) return this;
          var i = this.left.length;
          return o <= i
            ? this.left.slice(r, o)
            : r >= i
              ? this.right.slice(r - i, o - i)
              : this.left.slice(r, i).append(this.right.slice(0, o - i));
        }),
        (e.prototype.leafAppend = function (r) {
          var o = this.right.leafAppend(r);
          if (o) return new e(this.left, o);
        }),
        (e.prototype.leafPrepend = function (r) {
          var o = this.left.leafPrepend(r);
          if (o) return new e(o, this.right);
        }),
        (e.prototype.appendInner = function (r) {
          return this.left.depth >= Math.max(this.right.depth, r.depth) + 1
            ? new e(this.left, new e(this.right, r))
            : new e(this, r);
        }),
        e
      );
    })(Me),
    Au = Me;
  var iT = 500,
    ir = class t {
      constructor(e, n) {
        ((this.items = e), (this.eventCount = n));
      }
      popEvent(e, n) {
        if (this.eventCount == 0) return null;
        let r = this.items.length;
        for (; ; r--)
          if (this.items.get(r - 1).selection) {
            --r;
            break;
          }
        let o, i;
        n && ((o = this.remapping(r, this.items.length)), (i = o.maps.length));
        let s = e.tr,
          l,
          a,
          c = [],
          d = [];
        return (
          this.items.forEach(
            (u, f) => {
              if (!u.step) {
                (o || ((o = this.remapping(r, f + 1)), (i = o.maps.length)), i--, d.push(u));
                return;
              }
              if (o) {
                d.push(new It(u.map));
                let h = u.step.map(o.slice(i)),
                  p;
                (h &&
                  s.maybeStep(h).doc &&
                  ((p = s.mapping.maps[s.mapping.maps.length - 1]),
                  c.push(new It(p, void 0, void 0, c.length + d.length))),
                  i--,
                  p && o.appendMap(p, i));
              } else s.maybeStep(u.step);
              if (u.selection)
                return (
                  (l = o ? u.selection.map(o.slice(i)) : u.selection),
                  (a = new t(
                    this.items.slice(0, r).append(d.reverse().concat(c)),
                    this.eventCount - 1
                  )),
                  !1
                );
            },
            this.items.length,
            0
          ),
          { remaining: a, transform: s, selection: l }
        );
      }
      addTransform(e, n, r, o) {
        let i = [],
          s = this.eventCount,
          l = this.items,
          a = !o && l.length ? l.get(l.length - 1) : null;
        for (let d = 0; d < e.steps.length; d++) {
          let u = e.steps[d].invert(e.docs[d]),
            f = new It(e.mapping.maps[d], u, n),
            h;
          ((h = a && a.merge(f)) && ((f = h), d ? i.pop() : (l = l.slice(0, l.length - 1))),
            i.push(f),
            n && (s++, (n = void 0)),
            o || (a = f));
        }
        let c = s - r.depth;
        return (c > lT && ((l = sT(l, c)), (s -= c)), new t(l.append(i), s));
      }
      remapping(e, n) {
        let r = new Lo();
        return (
          this.items.forEach(
            (o, i) => {
              let s =
                o.mirrorOffset != null && i - o.mirrorOffset >= e
                  ? r.maps.length - o.mirrorOffset
                  : void 0;
              r.appendMap(o.map, s);
            },
            e,
            n
          ),
          r
        );
      }
      addMaps(e) {
        return this.eventCount == 0
          ? this
          : new t(this.items.append(e.map((n) => new It(n))), this.eventCount);
      }
      rebased(e, n) {
        if (!this.eventCount) return this;
        let r = [],
          o = Math.max(0, this.items.length - n),
          i = e.mapping,
          s = e.steps.length,
          l = this.eventCount;
        this.items.forEach((f) => {
          f.selection && l--;
        }, o);
        let a = n;
        this.items.forEach((f) => {
          let h = i.getMirror(--a);
          if (h == null) return;
          s = Math.min(s, h);
          let p = i.maps[h];
          if (f.step) {
            let m = e.steps[h].invert(e.docs[h]),
              g = f.selection && f.selection.map(i.slice(a + 1, h));
            (g && l++, r.push(new It(p, m, g)));
          } else r.push(new It(p));
        }, o);
        let c = [];
        for (let f = n; f < s; f++) c.push(new It(i.maps[f]));
        let d = this.items.slice(0, o).append(c).append(r),
          u = new t(d, l);
        return (u.emptyItemCount() > iT && (u = u.compress(this.items.length - r.length)), u);
      }
      emptyItemCount() {
        let e = 0;
        return (
          this.items.forEach((n) => {
            n.step || e++;
          }),
          e
        );
      }
      compress(e = this.items.length) {
        let n = this.remapping(0, e),
          r = n.maps.length,
          o = [],
          i = 0;
        return (
          this.items.forEach(
            (s, l) => {
              if (l >= e) (o.push(s), s.selection && i++);
              else if (s.step) {
                let a = s.step.map(n.slice(r)),
                  c = a && a.getMap();
                if ((r--, c && n.appendMap(c, r), a)) {
                  let d = s.selection && s.selection.map(n.slice(r));
                  d && i++;
                  let u = new It(c.invert(), a, d),
                    f,
                    h = o.length - 1;
                  (f = o.length && o[h].merge(u)) ? (o[h] = f) : o.push(u);
                }
              } else s.map && r--;
            },
            this.items.length,
            0
          ),
          new t(Au.from(o.reverse()), i)
        );
      }
    };
  ir.empty = new ir(Au.empty, 0);
  function sT(t, e) {
    let n;
    return (
      t.forEach((r, o) => {
        if (r.selection && e-- == 0) return ((n = o), !1);
      }),
      t.slice(n)
    );
  }
  var It = class t {
      constructor(e, n, r, o) {
        ((this.map = e), (this.step = n), (this.selection = r), (this.mirrorOffset = o));
      }
      merge(e) {
        if (this.step && e.step && !e.selection) {
          let n = e.step.merge(this.step);
          if (n) return new t(n.getMap().invert(), n, this.selection);
        }
      }
    },
    Ot = class {
      constructor(e, n, r, o, i) {
        ((this.done = e),
          (this.undone = n),
          (this.prevRanges = r),
          (this.prevTime = o),
          (this.prevComposition = i));
      }
    },
    lT = 20;
  function aT(t, e, n, r) {
    let o = n.getMeta(or),
      i;
    if (o) return o.historyState;
    n.getMeta(uT) && (t = new Ot(t.done, t.undone, null, 0, -1));
    let s = n.getMeta('appendedTransaction');
    if (n.steps.length == 0) return t;
    if (s && s.getMeta(or))
      return s.getMeta(or).redo
        ? new Ot(
            t.done.addTransform(n, void 0, r, _l(e)),
            t.undone,
            vy(n.mapping.maps),
            t.prevTime,
            t.prevComposition
          )
        : new Ot(
            t.done,
            t.undone.addTransform(n, void 0, r, _l(e)),
            null,
            t.prevTime,
            t.prevComposition
          );
    if (n.getMeta('addToHistory') !== !1 && !(s && s.getMeta('addToHistory') === !1)) {
      let l = n.getMeta('composition'),
        a =
          t.prevTime == 0 ||
          (!s &&
            t.prevComposition != l &&
            (t.prevTime < (n.time || 0) - r.newGroupDelay || !cT(n, t.prevRanges))),
        c = s ? Nu(t.prevRanges, n.mapping) : vy(n.mapping.maps);
      return new Ot(
        t.done.addTransform(n, a ? e.selection.getBookmark() : void 0, r, _l(e)),
        ir.empty,
        c,
        n.time,
        l ?? t.prevComposition
      );
    } else
      return (i = n.getMeta('rebased'))
        ? new Ot(
            t.done.rebased(n, i),
            t.undone.rebased(n, i),
            Nu(t.prevRanges, n.mapping),
            t.prevTime,
            t.prevComposition
          )
        : new Ot(
            t.done.addMaps(n.mapping.maps),
            t.undone.addMaps(n.mapping.maps),
            Nu(t.prevRanges, n.mapping),
            t.prevTime,
            t.prevComposition
          );
  }
  function cT(t, e) {
    if (!e) return !1;
    if (!t.docChanged) return !0;
    let n = !1;
    return (
      t.mapping.maps[0].forEach((r, o) => {
        for (let i = 0; i < e.length; i += 2) r <= e[i + 1] && o >= e[i] && (n = !0);
      }),
      n
    );
  }
  function vy(t) {
    let e = [];
    for (let n = t.length - 1; n >= 0 && e.length == 0; n--)
      t[n].forEach((r, o, i, s) => e.push(i, s));
    return e;
  }
  function Nu(t, e) {
    if (!t) return null;
    let n = [];
    for (let r = 0; r < t.length; r += 2) {
      let o = e.map(t[r], 1),
        i = e.map(t[r + 1], -1);
      o <= i && n.push(o, i);
    }
    return n;
  }
  function dT(t, e, n) {
    let r = _l(e),
      o = or.get(e).spec.config,
      i = (n ? t.undone : t.done).popEvent(e, r);
    if (!i) return null;
    let s = i.selection.resolve(i.transform.doc),
      l = (n ? t.done : t.undone).addTransform(i.transform, e.selection.getBookmark(), o, r),
      a = new Ot(n ? l : i.remaining, n ? i.remaining : l, null, 0, -1);
    return i.transform.setSelection(s).setMeta(or, { redo: n, historyState: a });
  }
  var Iu = !1,
    Ey = null;
  function _l(t) {
    let e = t.plugins;
    if (Ey != e) {
      ((Iu = !1), (Ey = e));
      for (let n = 0; n < e.length; n++)
        if (e[n].spec.historyPreserveItems) {
          Iu = !0;
          break;
        }
    }
    return Iu;
  }
  var or = new I('history'),
    uT = new I('closeHistory');
  function Ay(t = {}) {
    return (
      (t = { depth: t.depth || 100, newGroupDelay: t.newGroupDelay || 500 }),
      new E({
        key: or,
        state: {
          init() {
            return new Ot(ir.empty, ir.empty, null, 0, -1);
          },
          apply(e, n, r) {
            return aT(n, r, e, t);
          },
        },
        config: t,
        props: {
          handleDOMEvents: {
            beforeinput(e, n) {
              let r = n.inputType,
                o = r == 'historyUndo' ? Ou : r == 'historyRedo' ? Du : null;
              return !o || !e.editable ? !1 : (n.preventDefault(), o(e.state, e.dispatch));
            },
          },
        },
      })
    );
  }
  function Bl(t, e) {
    return (n, r) => {
      let o = or.getState(n);
      if (!o || (t ? o.undone : o.done).eventCount == 0) return !1;
      if (r) {
        let i = dT(o, n, t);
        i && r(e ? i.scrollIntoView() : i);
      }
      return !0;
    };
  }
  var Ou = Bl(!1, !0),
    Du = Bl(!0, !0),
    fL = Bl(!1, !1),
    hL = Bl(!0, !1);
  var wL = B.create({
      name: 'characterCount',
      addOptions() {
        return {
          limit: null,
          mode: 'textSize',
          textCounter: (t) => t.length,
          wordCounter: (t) => t.split(' ').filter((e) => e !== '').length,
        };
      },
      addStorage() {
        return { characters: () => 0, words: () => 0 };
      },
      onBeforeCreate() {
        ((this.storage.characters = (t) => {
          let e = t?.node || this.editor.state.doc;
          if ((t?.mode || this.options.mode) === 'textSize') {
            let r = e.textBetween(0, e.content.size, void 0, ' ');
            return this.options.textCounter(r);
          }
          return e.nodeSize;
        }),
          (this.storage.words = (t) => {
            let e = t?.node || this.editor.state.doc,
              n = e.textBetween(0, e.content.size, ' ', ' ');
            return this.options.wordCounter(n);
          }));
      },
      addProseMirrorPlugins() {
        let t = !1;
        return [
          new E({
            key: new I('characterCount'),
            appendTransaction: (e, n, r) => {
              if (t) return;
              let o = this.options.limit;
              if (o == null || o === 0) {
                t = !0;
                return;
              }
              let i = this.storage.characters({ node: r.doc });
              if (i > o) {
                let s = i - o,
                  l = 0,
                  a = s;
                console.warn(
                  `[CharacterCount] Initial content exceeded limit of ${o} characters. Content was automatically trimmed.`
                );
                let c = r.tr.deleteRange(l, a);
                return ((t = !0), c);
              }
              t = !0;
            },
            filterTransaction: (e, n) => {
              let r = this.options.limit;
              if (!e.docChanged || r === 0 || r === null || r === void 0) return !0;
              let o = this.storage.characters({ node: n.doc }),
                i = this.storage.characters({ node: e.doc });
              if (i <= r || (o > r && i > r && i <= o)) return !0;
              if ((o > r && i > r && i > o) || !e.getMeta('paste')) return !1;
              let l = e.selection.$head.pos,
                a = i - r,
                c = l - a,
                d = l;
              return (e.deleteRange(c, d), !(this.storage.characters({ node: e.doc }) > r));
            },
          }),
        ];
      },
    }),
    Iy = B.create({
      name: 'dropCursor',
      addOptions() {
        return { color: 'currentColor', width: 1, class: void 0 };
      },
      addProseMirrorPlugins() {
        return [Sy(this.options)];
      },
    }),
    TL = B.create({
      name: 'focus',
      addOptions() {
        return { className: 'has-focus', mode: 'all' };
      },
      addProseMirrorPlugins() {
        return [
          new E({
            key: new I('focus'),
            props: {
              decorations: ({ doc: t, selection: e }) => {
                let { isEditable: n, isFocused: r } = this.editor,
                  { anchor: o } = e,
                  i = [];
                if (!n || !r) return W.create(t, []);
                let s = 0;
                this.options.mode === 'deepest' &&
                  t.descendants((a, c) => {
                    if (a.isText) return;
                    if (!(o >= c && o <= c + a.nodeSize - 1)) return !1;
                    s += 1;
                  });
                let l = 0;
                return (
                  t.descendants((a, c) => {
                    if (a.isText || !(o >= c && o <= c + a.nodeSize - 1)) return !1;
                    if (
                      ((l += 1),
                      (this.options.mode === 'deepest' && s - l > 0) ||
                        (this.options.mode === 'shallowest' && l > 1))
                    )
                      return this.options.mode === 'deepest';
                    i.push(K.node(c, c + a.nodeSize, { class: this.options.className }));
                  }),
                  W.create(t, i)
                );
              },
            },
          }),
        ];
      },
    }),
    Oy = B.create({
      name: 'gapCursor',
      addProseMirrorPlugins() {
        return [My()];
      },
      extendNodeSchema(t) {
        var e;
        let n = { name: t.name, options: t.options, storage: t.storage };
        return { allowGapCursor: (e = q(R(t, 'allowGapCursor', n))) != null ? e : null };
      },
    }),
    $l = B.create({
      name: 'placeholder',
      addOptions() {
        return {
          emptyEditorClass: 'is-editor-empty',
          emptyNodeClass: 'is-empty',
          placeholder: 'Write something \u2026',
          showOnlyWhenEditable: !0,
          showOnlyCurrent: !0,
          includeChildren: !1,
        };
      },
      addProseMirrorPlugins() {
        return [
          new E({
            key: new I('placeholder'),
            props: {
              decorations: ({ doc: t, selection: e }) => {
                let n = this.editor.isEditable || !this.options.showOnlyWhenEditable,
                  { anchor: r } = e,
                  o = [];
                if (!n) return null;
                let i = this.editor.isEmpty;
                return (
                  t.descendants((s, l) => {
                    let a = r >= l && r <= l + s.nodeSize,
                      c = !s.isLeaf && Go(s);
                    if ((a || !this.options.showOnlyCurrent) && c) {
                      let d = [this.options.emptyNodeClass];
                      i && d.push(this.options.emptyEditorClass);
                      let u = K.node(l, l + s.nodeSize, {
                        class: d.join(' '),
                        'data-placeholder':
                          typeof this.options.placeholder == 'function'
                            ? this.options.placeholder({
                                editor: this.editor,
                                node: s,
                                pos: l,
                                hasAnchor: a,
                              })
                            : this.options.placeholder,
                      });
                      o.push(u);
                    }
                    return this.options.includeChildren;
                  }),
                  W.create(t, o)
                );
              },
            },
          }),
        ];
      },
    }),
    LL = B.create({
      name: 'selection',
      addOptions() {
        return { className: 'selection' };
      },
      addProseMirrorPlugins() {
        let { editor: t, options: e } = this;
        return [
          new E({
            key: new I('selection'),
            props: {
              decorations(n) {
                return n.selection.empty ||
                  t.isFocused ||
                  !t.isEditable ||
                  Ks(n.selection) ||
                  t.view.dragging
                  ? null
                  : W.create(n.doc, [
                      K.inline(n.selection.from, n.selection.to, { class: e.className }),
                    ]);
              },
            },
          }),
        ];
      },
    });
  function Ny({ types: t, node: e }) {
    return (e && Array.isArray(t) && t.includes(e.type)) || e?.type === t;
  }
  var Dy = B.create({
      name: 'trailingNode',
      addOptions() {
        return { node: void 0, notAfter: [] };
      },
      addProseMirrorPlugins() {
        var t;
        let e = new I(this.name),
          n =
            this.options.node ||
            ((t = this.editor.schema.topNodeType.contentMatch.defaultType) == null
              ? void 0
              : t.name) ||
            'paragraph',
          r = Object.entries(this.editor.schema.nodes)
            .map(([, o]) => o)
            .filter((o) => (this.options.notAfter || []).concat(n).includes(o.name));
        return [
          new E({
            key: e,
            appendTransaction: (o, i, s) => {
              let { doc: l, tr: a, schema: c } = s,
                d = e.getState(s),
                u = l.content.size,
                f = c.nodes[n];
              if (d) return a.insert(u, f.create());
            },
            state: {
              init: (o, i) => {
                let s = i.tr.doc.lastChild;
                return !Ny({ node: s, types: r });
              },
              apply: (o, i) => {
                if (!o.docChanged || o.getMeta('__uniqueIDTransaction')) return i;
                let s = o.doc.lastChild;
                return !Ny({ node: s, types: r });
              },
            },
          }),
        ];
      },
    }),
    Ry = B.create({
      name: 'undoRedo',
      addOptions() {
        return { depth: 100, newGroupDelay: 500 };
      },
      addCommands() {
        return {
          undo:
            () =>
            ({ state: t, dispatch: e }) =>
              Ou(t, e),
          redo:
            () =>
            ({ state: t, dispatch: e }) =>
              Du(t, e),
        };
      },
      addProseMirrorPlugins() {
        return [Ay(this.options)];
      },
      addKeyboardShortcuts() {
        return {
          'Mod-z': () => this.editor.commands.undo(),
          'Shift-Mod-z': () => this.editor.commands.redo(),
          'Mod-y': () => this.editor.commands.redo(),
          'Mod-\u044F': () => this.editor.commands.undo(),
          'Shift-Mod-\u044F': () => this.editor.commands.redo(),
        };
      },
    });
  var Ly = B.create({
    name: 'starterKit',
    addExtensions() {
      var t, e, n, r;
      let o = [];
      return (
        this.options.bold !== !1 && o.push(Ug.configure(this.options.bold)),
        this.options.blockquote !== !1 && o.push(zg.configure(this.options.blockquote)),
        this.options.bulletList !== !1 && o.push(ku.configure(this.options.bulletList)),
        this.options.code !== !1 && o.push(Hg.configure(this.options.code)),
        this.options.codeBlock !== !1 && o.push(Fg.configure(this.options.codeBlock)),
        this.options.document !== !1 && o.push(Vg.configure(this.options.document)),
        this.options.dropcursor !== !1 && o.push(Iy.configure(this.options.dropcursor)),
        this.options.gapcursor !== !1 && o.push(Oy.configure(this.options.gapcursor)),
        this.options.hardBreak !== !1 && o.push(Wg.configure(this.options.hardBreak)),
        this.options.heading !== !1 && o.push(Xs.configure(this.options.heading)),
        this.options.undoRedo !== !1 && o.push(Ry.configure(this.options.undoRedo)),
        this.options.horizontalRule !== !1 && o.push(jg.configure(this.options.horizontalRule)),
        this.options.italic !== !1 && o.push(Kg.configure(this.options.italic)),
        this.options.listItem !== !1 && o.push(Su.configure(this.options.listItem)),
        this.options.listKeymap !== !1 &&
          o.push(Mu.configure((t = this.options) == null ? void 0 : t.listKeymap)),
        this.options.link !== !1 &&
          o.push(Dl.configure((e = this.options) == null ? void 0 : e.link)),
        this.options.orderedList !== !1 && o.push(Tu.configure(this.options.orderedList)),
        this.options.paragraph !== !1 && o.push(wy.configure(this.options.paragraph)),
        this.options.strike !== !1 && o.push(xy.configure(this.options.strike)),
        this.options.text !== !1 && o.push(ky.configure(this.options.text)),
        this.options.underline !== !1 &&
          o.push(Rl.configure((n = this.options) == null ? void 0 : n.underline)),
        this.options.trailingNode !== !1 &&
          o.push(Dy.configure((r = this.options) == null ? void 0 : r.trailingNode)),
        o
      );
    },
  });
  var Lu, Pu;
  if (typeof WeakMap < 'u') {
    let t = new WeakMap();
    ((Lu = (e) => t.get(e)), (Pu = (e, n) => (t.set(e, n), n)));
  } else {
    let t = [],
      n = 0;
    ((Lu = (r) => {
      for (let o = 0; o < t.length; o += 2) if (t[o] == r) return t[o + 1];
    }),
      (Pu = (r, o) => (n == 10 && (n = 0), (t[n++] = r), (t[n++] = o))));
  }
  var ie = class {
    constructor(t, e, n, r) {
      ((this.width = t), (this.height = e), (this.map = n), (this.problems = r));
    }
    findCell(t) {
      for (let e = 0; e < this.map.length; e++) {
        let n = this.map[e];
        if (n != t) continue;
        let r = e % this.width,
          o = (e / this.width) | 0,
          i = r + 1,
          s = o + 1;
        for (let l = 1; i < this.width && this.map[e + l] == n; l++) i++;
        for (let l = 1; s < this.height && this.map[e + this.width * l] == n; l++) s++;
        return { left: r, top: o, right: i, bottom: s };
      }
      throw new RangeError(`No cell with offset ${t} found`);
    }
    colCount(t) {
      for (let e = 0; e < this.map.length; e++) if (this.map[e] == t) return e % this.width;
      throw new RangeError(`No cell with offset ${t} found`);
    }
    nextCell(t, e, n) {
      let { left: r, right: o, top: i, bottom: s } = this.findCell(t);
      return e == 'horiz'
        ? (n < 0 ? r == 0 : o == this.width)
          ? null
          : this.map[i * this.width + (n < 0 ? r - 1 : o)]
        : (n < 0 ? i == 0 : s == this.height)
          ? null
          : this.map[r + this.width * (n < 0 ? i - 1 : s)];
    }
    rectBetween(t, e) {
      let { left: n, right: r, top: o, bottom: i } = this.findCell(t),
        { left: s, right: l, top: a, bottom: c } = this.findCell(e);
      return {
        left: Math.min(n, s),
        top: Math.min(o, a),
        right: Math.max(r, l),
        bottom: Math.max(i, c),
      };
    }
    cellsInRect(t) {
      let e = [],
        n = {};
      for (let r = t.top; r < t.bottom; r++)
        for (let o = t.left; o < t.right; o++) {
          let i = r * this.width + o,
            s = this.map[i];
          n[s] ||
            ((n[s] = !0),
            !(
              (o == t.left && o && this.map[i - 1] == s) ||
              (r == t.top && r && this.map[i - this.width] == s)
            ) && e.push(s));
        }
      return e;
    }
    positionAt(t, e, n) {
      for (let r = 0, o = 0; ; r++) {
        let i = o + n.child(r).nodeSize;
        if (r == t) {
          let s = e + t * this.width,
            l = (t + 1) * this.width;
          for (; s < l && this.map[s] < o; ) s++;
          return s == l ? i - 1 : this.map[s];
        }
        o = i;
      }
    }
    static get(t) {
      return Lu(t) || Pu(t, fT(t));
    }
  };
  function fT(t) {
    if (t.type.spec.tableRole != 'table') throw new RangeError('Not a table node: ' + t.type.name);
    let e = hT(t),
      n = t.childCount,
      r = [],
      o = 0,
      i = null,
      s = [];
    for (let c = 0, d = e * n; c < d; c++) r[c] = 0;
    for (let c = 0, d = 0; c < n; c++) {
      let u = t.child(c);
      d++;
      for (let p = 0; ; p++) {
        for (; o < r.length && r[o] != 0; ) o++;
        if (p == u.childCount) break;
        let m = u.child(p),
          { colspan: g, rowspan: y, colwidth: b } = m.attrs;
        for (let x = 0; x < y; x++) {
          if (x + c >= n) {
            (i || (i = [])).push({ type: 'overlong_rowspan', pos: d, n: y - x });
            break;
          }
          let M = o + x * e;
          for (let S = 0; S < g; S++) {
            r[M + S] == 0
              ? (r[M + S] = d)
              : (i || (i = [])).push({ type: 'collision', row: c, pos: d, n: g - S });
            let O = b && b[S];
            if (O) {
              let v = ((M + S) % e) * 2,
                P = s[v];
              P == null || (P != O && s[v + 1] == 1)
                ? ((s[v] = O), (s[v + 1] = 1))
                : P == O && s[v + 1]++;
            }
          }
        }
        ((o += g), (d += m.nodeSize));
      }
      let f = (c + 1) * e,
        h = 0;
      for (; o < f; ) r[o++] == 0 && h++;
      (h && (i || (i = [])).push({ type: 'missing', row: c, n: h }), d++);
    }
    (e === 0 || n === 0) && (i || (i = [])).push({ type: 'zero_sized' });
    let l = new ie(e, n, r, i),
      a = !1;
    for (let c = 0; !a && c < s.length; c += 2) s[c] != null && s[c + 1] < n && (a = !0);
    return (a && pT(l, s, t), l);
  }
  function hT(t) {
    let e = -1,
      n = !1;
    for (let r = 0; r < t.childCount; r++) {
      let o = t.child(r),
        i = 0;
      if (n)
        for (let s = 0; s < r; s++) {
          let l = t.child(s);
          for (let a = 0; a < l.childCount; a++) {
            let c = l.child(a);
            s + c.attrs.rowspan > r && (i += c.attrs.colspan);
          }
        }
      for (let s = 0; s < o.childCount; s++) {
        let l = o.child(s);
        ((i += l.attrs.colspan), l.attrs.rowspan > 1 && (n = !0));
      }
      e == -1 ? (e = i) : e != i && (e = Math.max(e, i));
    }
    return e;
  }
  function pT(t, e, n) {
    t.problems || (t.problems = []);
    let r = {};
    for (let o = 0; o < t.map.length; o++) {
      let i = t.map[o];
      if (r[i]) continue;
      r[i] = !0;
      let s = n.nodeAt(i);
      if (!s) throw new RangeError(`No cell with offset ${i} found`);
      let l = null,
        a = s.attrs;
      for (let c = 0; c < a.colspan; c++) {
        let d = e[((o + c) % t.width) * 2];
        d != null && (!a.colwidth || a.colwidth[c] != d) && ((l || (l = mT(a)))[c] = d);
      }
      l && t.problems.unshift({ type: 'colwidth mismatch', pos: i, colwidth: l });
    }
  }
  function mT(t) {
    if (t.colwidth) return t.colwidth.slice();
    let e = [];
    for (let n = 0; n < t.colspan; n++) e.push(0);
    return e;
  }
  function Le(t) {
    let e = t.cached.tableNodeTypes;
    if (!e) {
      e = t.cached.tableNodeTypes = {};
      for (let n in t.nodes) {
        let r = t.nodes[n],
          o = r.spec.tableRole;
        o && (e[o] = r);
      }
    }
    return e;
  }
  var vn = new I('selectingCells');
  function jr(t) {
    for (let e = t.depth - 1; e > 0; e--)
      if (t.node(e).type.spec.tableRole == 'row') return t.node(0).resolve(t.before(e + 1));
    return null;
  }
  function gT(t) {
    for (let e = t.depth; e > 0; e--) {
      let n = t.node(e).type.spec.tableRole;
      if (n === 'cell' || n === 'header_cell') return t.node(e);
    }
    return null;
  }
  function bt(t) {
    let e = t.selection.$head;
    for (let n = e.depth; n > 0; n--) if (e.node(n).type.spec.tableRole == 'row') return !0;
    return !1;
  }
  function Wl(t) {
    let e = t.selection;
    if ('$anchorCell' in e && e.$anchorCell)
      return e.$anchorCell.pos > e.$headCell.pos ? e.$anchorCell : e.$headCell;
    if ('node' in e && e.node && e.node.type.spec.tableRole == 'cell') return e.$anchor;
    let n = jr(e.$head) || yT(e.$head);
    if (n) return n;
    throw new RangeError(`No cell found around position ${e.head}`);
  }
  function yT(t) {
    for (let e = t.nodeAfter, n = t.pos; e; e = e.firstChild, n++) {
      let r = e.type.spec.tableRole;
      if (r == 'cell' || r == 'header_cell') return t.doc.resolve(n);
    }
    for (let e = t.nodeBefore, n = t.pos; e; e = e.lastChild, n--) {
      let r = e.type.spec.tableRole;
      if (r == 'cell' || r == 'header_cell') return t.doc.resolve(n - e.nodeSize);
    }
  }
  function _u(t) {
    return t.parent.type.spec.tableRole == 'row' && !!t.nodeAfter;
  }
  function bT(t) {
    return t.node(0).resolve(t.pos + t.nodeAfter.nodeSize);
  }
  function zu(t, e) {
    return t.depth == e.depth && t.pos >= e.start(-1) && t.pos <= e.end(-1);
  }
  function Wy(t, e, n) {
    let r = t.node(-1),
      o = ie.get(r),
      i = t.start(-1),
      s = o.nextCell(t.pos - i, e, n);
    return s == null ? null : t.node(0).resolve(i + s);
  }
  function sr(t, e, n = 1) {
    let r = { ...t, colspan: t.colspan - n };
    return (
      r.colwidth &&
        ((r.colwidth = r.colwidth.slice()),
        r.colwidth.splice(e, n),
        r.colwidth.some((o) => o > 0) || (r.colwidth = null)),
      r
    );
  }
  function jy(t, e, n = 1) {
    let r = { ...t, colspan: t.colspan + n };
    if (r.colwidth) {
      r.colwidth = r.colwidth.slice();
      for (let o = 0; o < n; o++) r.colwidth.splice(e, 0, 0);
    }
    return r;
  }
  function wT(t, e, n) {
    let r = Le(e.type.schema).header_cell;
    for (let o = 0; o < t.height; o++) if (e.nodeAt(t.map[n + o * t.width]).type != r) return !1;
    return !0;
  }
  var Q = class nn extends D {
    constructor(e, n = e) {
      let r = e.node(-1),
        o = ie.get(r),
        i = e.start(-1),
        s = o.rectBetween(e.pos - i, n.pos - i),
        l = e.node(0),
        a = o.cellsInRect(s).filter((d) => d != n.pos - i);
      a.unshift(n.pos - i);
      let c = a.map((d) => {
        let u = r.nodeAt(d);
        if (!u) throw new RangeError(`No cell with offset ${d} found`);
        let f = i + d + 1;
        return new Dr(l.resolve(f), l.resolve(f + u.content.size));
      });
      (super(c[0].$from, c[0].$to, c), (this.$anchorCell = e), (this.$headCell = n));
    }
    map(e, n) {
      let r = e.resolve(n.map(this.$anchorCell.pos)),
        o = e.resolve(n.map(this.$headCell.pos));
      if (_u(r) && _u(o) && zu(r, o)) {
        let i = this.$anchorCell.node(-1) != r.node(-1);
        return i && this.isRowSelection()
          ? nn.rowSelection(r, o)
          : i && this.isColSelection()
            ? nn.colSelection(r, o)
            : new nn(r, o);
      }
      return T.between(r, o);
    }
    content() {
      let e = this.$anchorCell.node(-1),
        n = ie.get(e),
        r = this.$anchorCell.start(-1),
        o = n.rectBetween(this.$anchorCell.pos - r, this.$headCell.pos - r),
        i = {},
        s = [];
      for (let a = o.top; a < o.bottom; a++) {
        let c = [];
        for (let d = a * n.width + o.left, u = o.left; u < o.right; u++, d++) {
          let f = n.map[d];
          if (i[f]) continue;
          i[f] = !0;
          let h = n.findCell(f),
            p = e.nodeAt(f);
          if (!p) throw new RangeError(`No cell with offset ${f} found`);
          let m = o.left - h.left,
            g = h.right - o.right;
          if (m > 0 || g > 0) {
            let y = p.attrs;
            if (
              (m > 0 && (y = sr(y, 0, m)), g > 0 && (y = sr(y, y.colspan - g, g)), h.left < o.left)
            ) {
              if (((p = p.type.createAndFill(y)), !p))
                throw new RangeError(`Could not create cell with attrs ${JSON.stringify(y)}`);
            } else p = p.type.create(y, p.content);
          }
          if (h.top < o.top || h.bottom > o.bottom) {
            let y = { ...p.attrs, rowspan: Math.min(h.bottom, o.bottom) - Math.max(h.top, o.top) };
            h.top < o.top ? (p = p.type.createAndFill(y)) : (p = p.type.create(y, p.content));
          }
          c.push(p);
        }
        s.push(e.child(a).copy(w.from(c)));
      }
      let l = this.isColSelection() && this.isRowSelection() ? e : s;
      return new C(w.from(l), 1, 1);
    }
    replace(e, n = C.empty) {
      let r = e.steps.length,
        o = this.ranges;
      for (let s = 0; s < o.length; s++) {
        let { $from: l, $to: a } = o[s],
          c = e.mapping.slice(r);
        e.replace(c.map(l.pos), c.map(a.pos), s ? C.empty : n);
      }
      let i = D.findFrom(e.doc.resolve(e.mapping.slice(r).map(this.to)), -1);
      i && e.setSelection(i);
    }
    replaceWith(e, n) {
      this.replace(e, new C(w.from(n), 0, 0));
    }
    forEachCell(e) {
      let n = this.$anchorCell.node(-1),
        r = ie.get(n),
        o = this.$anchorCell.start(-1),
        i = r.cellsInRect(r.rectBetween(this.$anchorCell.pos - o, this.$headCell.pos - o));
      for (let s = 0; s < i.length; s++) e(n.nodeAt(i[s]), o + i[s]);
    }
    isColSelection() {
      let e = this.$anchorCell.index(-1),
        n = this.$headCell.index(-1);
      if (Math.min(e, n) > 0) return !1;
      let r = e + this.$anchorCell.nodeAfter.attrs.rowspan,
        o = n + this.$headCell.nodeAfter.attrs.rowspan;
      return Math.max(r, o) == this.$headCell.node(-1).childCount;
    }
    static colSelection(e, n = e) {
      let r = e.node(-1),
        o = ie.get(r),
        i = e.start(-1),
        s = o.findCell(e.pos - i),
        l = o.findCell(n.pos - i),
        a = e.node(0);
      return (
        s.top <= l.top
          ? (s.top > 0 && (e = a.resolve(i + o.map[s.left])),
            l.bottom < o.height &&
              (n = a.resolve(i + o.map[o.width * (o.height - 1) + l.right - 1])))
          : (l.top > 0 && (n = a.resolve(i + o.map[l.left])),
            s.bottom < o.height &&
              (e = a.resolve(i + o.map[o.width * (o.height - 1) + s.right - 1]))),
        new nn(e, n)
      );
    }
    isRowSelection() {
      let e = this.$anchorCell.node(-1),
        n = ie.get(e),
        r = this.$anchorCell.start(-1),
        o = n.colCount(this.$anchorCell.pos - r),
        i = n.colCount(this.$headCell.pos - r);
      if (Math.min(o, i) > 0) return !1;
      let s = o + this.$anchorCell.nodeAfter.attrs.colspan,
        l = i + this.$headCell.nodeAfter.attrs.colspan;
      return Math.max(s, l) == n.width;
    }
    eq(e) {
      return (
        e instanceof nn &&
        e.$anchorCell.pos == this.$anchorCell.pos &&
        e.$headCell.pos == this.$headCell.pos
      );
    }
    static rowSelection(e, n = e) {
      let r = e.node(-1),
        o = ie.get(r),
        i = e.start(-1),
        s = o.findCell(e.pos - i),
        l = o.findCell(n.pos - i),
        a = e.node(0);
      return (
        s.left <= l.left
          ? (s.left > 0 && (e = a.resolve(i + o.map[s.top * o.width])),
            l.right < o.width && (n = a.resolve(i + o.map[o.width * (l.top + 1) - 1])))
          : (l.left > 0 && (n = a.resolve(i + o.map[l.top * o.width])),
            s.right < o.width && (e = a.resolve(i + o.map[o.width * (s.top + 1) - 1]))),
        new nn(e, n)
      );
    }
    toJSON() {
      return { type: 'cell', anchor: this.$anchorCell.pos, head: this.$headCell.pos };
    }
    static fromJSON(e, n) {
      return new nn(e.resolve(n.anchor), e.resolve(n.head));
    }
    static create(e, n, r = n) {
      return new nn(e.resolve(n), e.resolve(r));
    }
    getBookmark() {
      return new xT(this.$anchorCell.pos, this.$headCell.pos);
    }
  };
  Q.prototype.visible = !1;
  D.jsonID('cell', Q);
  var xT = class Ky {
    constructor(e, n) {
      ((this.anchor = e), (this.head = n));
    }
    map(e) {
      return new Ky(e.map(this.anchor), e.map(this.head));
    }
    resolve(e) {
      let n = e.resolve(this.anchor),
        r = e.resolve(this.head);
      return n.parent.type.spec.tableRole == 'row' &&
        r.parent.type.spec.tableRole == 'row' &&
        n.index() < n.parent.childCount &&
        r.index() < r.parent.childCount &&
        zu(n, r)
        ? new Q(n, r)
        : D.near(r, 1);
    }
  };
  function kT(t) {
    if (!(t.selection instanceof Q)) return null;
    let e = [];
    return (
      t.selection.forEachCell((n, r) => {
        e.push(K.node(r, r + n.nodeSize, { class: 'selectedCell' }));
      }),
      W.create(t.doc, e)
    );
  }
  function ST({ $from: t, $to: e }) {
    if (t.pos == e.pos || t.pos < e.pos - 6) return !1;
    let n = t.pos,
      r = e.pos,
      o = t.depth;
    for (; o >= 0 && !(t.after(o + 1) < t.end(o)); o--, n++);
    for (let i = e.depth; i >= 0 && !(e.before(i + 1) > e.start(i)); i--, r--);
    return n == r && /row|table/.test(t.node(o).type.spec.tableRole);
  }
  function CT({ $from: t, $to: e }) {
    let n, r;
    for (let o = t.depth; o > 0; o--) {
      let i = t.node(o);
      if (i.type.spec.tableRole === 'cell' || i.type.spec.tableRole === 'header_cell') {
        n = i;
        break;
      }
    }
    for (let o = e.depth; o > 0; o--) {
      let i = e.node(o);
      if (i.type.spec.tableRole === 'cell' || i.type.spec.tableRole === 'header_cell') {
        r = i;
        break;
      }
    }
    return n !== r && e.parentOffset === 0;
  }
  function MT(t, e, n) {
    let r = (e || t).selection,
      o = (e || t).doc,
      i,
      s;
    if (r instanceof N && (s = r.node.type.spec.tableRole)) {
      if (s == 'cell' || s == 'header_cell') i = Q.create(o, r.from);
      else if (s == 'row') {
        let l = o.resolve(r.from + 1);
        i = Q.rowSelection(l, l);
      } else if (!n) {
        let l = ie.get(r.node),
          a = r.from + 1,
          c = a + l.map[l.width * l.height - 1];
        i = Q.create(o, a + 1, c);
      }
    } else
      r instanceof T && ST(r)
        ? (i = T.create(o, r.from))
        : r instanceof T && CT(r) && (i = T.create(o, r.$from.start(), r.$from.end()));
    return (i && (e || (e = t.tr)).setSelection(i), e);
  }
  var TT = new I('fix-tables');
  function qy(t, e, n, r) {
    let o = t.childCount,
      i = e.childCount;
    e: for (let s = 0, l = 0; s < i; s++) {
      let a = e.child(s);
      for (let c = l, d = Math.min(o, s + 3); c < d; c++)
        if (t.child(c) == a) {
          ((l = c + 1), (n += a.nodeSize));
          continue e;
        }
      (r(a, n),
        l < o && t.child(l).sameMarkup(a)
          ? qy(t.child(l), a, n + 1, r)
          : a.nodesBetween(0, a.content.size, r, n + 1),
        (n += a.nodeSize));
    }
  }
  function Uu(t, e) {
    let n,
      r = (o, i) => {
        o.type.spec.tableRole == 'table' && (n = vT(t, o, i, n));
      };
    return (e ? e.doc != t.doc && qy(e.doc, t.doc, 0, r) : t.doc.descendants(r), n);
  }
  function vT(t, e, n, r) {
    let o = ie.get(e);
    if (!o.problems) return r;
    r || (r = t.tr);
    let i = [];
    for (let a = 0; a < o.height; a++) i.push(0);
    for (let a = 0; a < o.problems.length; a++) {
      let c = o.problems[a];
      if (c.type == 'collision') {
        let d = e.nodeAt(c.pos);
        if (!d) continue;
        let u = d.attrs;
        for (let f = 0; f < u.rowspan; f++) i[c.row + f] += c.n;
        r.setNodeMarkup(r.mapping.map(n + 1 + c.pos), null, sr(u, u.colspan - c.n, c.n));
      } else if (c.type == 'missing') i[c.row] += c.n;
      else if (c.type == 'overlong_rowspan') {
        let d = e.nodeAt(c.pos);
        if (!d) continue;
        r.setNodeMarkup(r.mapping.map(n + 1 + c.pos), null, {
          ...d.attrs,
          rowspan: d.attrs.rowspan - c.n,
        });
      } else if (c.type == 'colwidth mismatch') {
        let d = e.nodeAt(c.pos);
        if (!d) continue;
        r.setNodeMarkup(r.mapping.map(n + 1 + c.pos), null, { ...d.attrs, colwidth: c.colwidth });
      } else if (c.type == 'zero_sized') {
        let d = r.mapping.map(n);
        r.delete(d, d + e.nodeSize);
      }
    }
    let s, l;
    for (let a = 0; a < i.length; a++) i[a] && (s == null && (s = a), (l = a));
    for (let a = 0, c = n + 1; a < o.height; a++) {
      let d = e.child(a),
        u = c + d.nodeSize,
        f = i[a];
      if (f > 0) {
        let h = 'cell';
        d.firstChild && (h = d.firstChild.type.spec.tableRole);
        let p = [];
        for (let g = 0; g < f; g++) {
          let y = Le(t.schema)[h].createAndFill();
          y && p.push(y);
        }
        let m = (a == 0 || s == a - 1) && l == a ? c + 1 : u - 1;
        r.insert(r.mapping.map(m), p);
      }
      c = u;
    }
    return r.setMeta(TT, { fixTables: !0 });
  }
  function Dt(t) {
    let e = t.selection,
      n = Wl(t),
      r = n.node(-1),
      o = n.start(-1),
      i = ie.get(r);
    return {
      ...(e instanceof Q
        ? i.rectBetween(e.$anchorCell.pos - o, e.$headCell.pos - o)
        : i.findCell(n.pos - o)),
      tableStart: o,
      map: i,
      table: r,
    };
  }
  function Yy(t, { map: e, tableStart: n, table: r }, o) {
    let i = o > 0 ? -1 : 0;
    wT(e, r, o + i) && (i = o == 0 || o == e.width ? null : 0);
    for (let s = 0; s < e.height; s++) {
      let l = s * e.width + o;
      if (o > 0 && o < e.width && e.map[l - 1] == e.map[l]) {
        let a = e.map[l],
          c = r.nodeAt(a);
        (t.setNodeMarkup(t.mapping.map(n + a), null, jy(c.attrs, o - e.colCount(a))),
          (s += c.attrs.rowspan - 1));
      } else {
        let a = i == null ? Le(r.type.schema).cell : r.nodeAt(e.map[l + i]).type,
          c = e.positionAt(s, o, r);
        t.insert(t.mapping.map(n + c), a.createAndFill());
      }
    }
    return t;
  }
  function Jy(t, e) {
    if (!bt(t)) return !1;
    if (e) {
      let n = Dt(t);
      e(Yy(t.tr, n, n.left));
    }
    return !0;
  }
  function Gy(t, e) {
    if (!bt(t)) return !1;
    if (e) {
      let n = Dt(t);
      e(Yy(t.tr, n, n.right));
    }
    return !0;
  }
  function ET(t, { map: e, table: n, tableStart: r }, o) {
    let i = t.mapping.maps.length;
    for (let s = 0; s < e.height; ) {
      let l = s * e.width + o,
        a = e.map[l],
        c = n.nodeAt(a),
        d = c.attrs;
      if ((o > 0 && e.map[l - 1] == a) || (o < e.width - 1 && e.map[l + 1] == a))
        t.setNodeMarkup(t.mapping.slice(i).map(r + a), null, sr(d, o - e.colCount(a)));
      else {
        let u = t.mapping.slice(i).map(r + a);
        t.delete(u, u + c.nodeSize);
      }
      s += d.rowspan;
    }
  }
  function Xy(t, e) {
    if (!bt(t)) return !1;
    if (e) {
      let n = Dt(t),
        r = t.tr;
      if (n.left == 0 && n.right == n.map.width) return !1;
      for (let o = n.right - 1; ET(r, n, o), o != n.left; o--) {
        let i = n.tableStart ? r.doc.nodeAt(n.tableStart - 1) : r.doc;
        if (!i) throw new RangeError('No table found');
        ((n.table = i), (n.map = ie.get(i)));
      }
      e(r);
    }
    return !0;
  }
  function AT(t, e, n) {
    var r;
    let o = Le(e.type.schema).header_cell;
    for (let i = 0; i < t.width; i++)
      if (((r = e.nodeAt(t.map[i + n * t.width])) === null || r === void 0 ? void 0 : r.type) != o)
        return !1;
    return !0;
  }
  function Qy(t, { map: e, tableStart: n, table: r }, o) {
    let i = n;
    for (let c = 0; c < o; c++) i += r.child(c).nodeSize;
    let s = [],
      l = o > 0 ? -1 : 0;
    AT(e, r, o + l) && (l = o == 0 || o == e.height ? null : 0);
    for (let c = 0, d = e.width * o; c < e.width; c++, d++)
      if (o > 0 && o < e.height && e.map[d] == e.map[d - e.width]) {
        let u = e.map[d],
          f = r.nodeAt(u).attrs;
        (t.setNodeMarkup(n + u, null, { ...f, rowspan: f.rowspan + 1 }), (c += f.colspan - 1));
      } else {
        var a;
        let u =
            l == null
              ? Le(r.type.schema).cell
              : (a = r.nodeAt(e.map[d + l * e.width])) === null || a === void 0
                ? void 0
                : a.type,
          f = u?.createAndFill();
        f && s.push(f);
      }
    return (t.insert(i, Le(r.type.schema).row.create(null, s)), t);
  }
  function Zy(t, e) {
    if (!bt(t)) return !1;
    if (e) {
      let n = Dt(t);
      e(Qy(t.tr, n, n.top));
    }
    return !0;
  }
  function e0(t, e) {
    if (!bt(t)) return !1;
    if (e) {
      let n = Dt(t);
      e(Qy(t.tr, n, n.bottom));
    }
    return !0;
  }
  function NT(t, { map: e, table: n, tableStart: r }, o) {
    let i = 0;
    for (let c = 0; c < o; c++) i += n.child(c).nodeSize;
    let s = i + n.child(o).nodeSize,
      l = t.mapping.maps.length;
    t.delete(i + r, s + r);
    let a = new Set();
    for (let c = 0, d = o * e.width; c < e.width; c++, d++) {
      let u = e.map[d];
      if (!a.has(u)) {
        if ((a.add(u), o > 0 && u == e.map[d - e.width])) {
          let f = n.nodeAt(u).attrs;
          (t.setNodeMarkup(t.mapping.slice(l).map(u + r), null, { ...f, rowspan: f.rowspan - 1 }),
            (c += f.colspan - 1));
        } else if (o < e.height && u == e.map[d + e.width]) {
          let f = n.nodeAt(u),
            h = f.attrs,
            p = f.type.create({ ...h, rowspan: f.attrs.rowspan - 1 }, f.content),
            m = e.positionAt(o + 1, c, n);
          (t.insert(t.mapping.slice(l).map(r + m), p), (c += h.colspan - 1));
        }
      }
    }
  }
  function t0(t, e) {
    if (!bt(t)) return !1;
    if (e) {
      let n = Dt(t),
        r = t.tr;
      if (n.top == 0 && n.bottom == n.map.height) return !1;
      for (let o = n.bottom - 1; NT(r, n, o), o != n.top; o--) {
        let i = n.tableStart ? r.doc.nodeAt(n.tableStart - 1) : r.doc;
        if (!i) throw new RangeError('No table found');
        ((n.table = i), (n.map = ie.get(n.table)));
      }
      e(r);
    }
    return !0;
  }
  function Py(t) {
    let e = t.content;
    return e.childCount == 1 && e.child(0).isTextblock && e.child(0).childCount == 0;
  }
  function IT({ width: t, height: e, map: n }, r) {
    let o = r.top * t + r.left,
      i = o,
      s = (r.bottom - 1) * t + r.left,
      l = o + (r.right - r.left - 1);
    for (let a = r.top; a < r.bottom; a++) {
      if ((r.left > 0 && n[i] == n[i - 1]) || (r.right < t && n[l] == n[l + 1])) return !0;
      ((i += t), (l += t));
    }
    for (let a = r.left; a < r.right; a++) {
      if ((r.top > 0 && n[o] == n[o - t]) || (r.bottom < e && n[s] == n[s + t])) return !0;
      (o++, s++);
    }
    return !1;
  }
  function Hu(t, e) {
    let n = t.selection;
    if (!(n instanceof Q) || n.$anchorCell.pos == n.$headCell.pos) return !1;
    let r = Dt(t),
      { map: o } = r;
    if (IT(o, r)) return !1;
    if (e) {
      let i = t.tr,
        s = {},
        l = w.empty,
        a,
        c;
      for (let d = r.top; d < r.bottom; d++)
        for (let u = r.left; u < r.right; u++) {
          let f = o.map[d * o.width + u],
            h = r.table.nodeAt(f);
          if (!(s[f] || !h))
            if (((s[f] = !0), a == null)) ((a = f), (c = h));
            else {
              Py(h) || (l = l.append(h.content));
              let p = i.mapping.map(f + r.tableStart);
              i.delete(p, p + h.nodeSize);
            }
        }
      if (a == null || c == null) return !0;
      if (
        (i.setNodeMarkup(a + r.tableStart, null, {
          ...jy(c.attrs, c.attrs.colspan, r.right - r.left - c.attrs.colspan),
          rowspan: r.bottom - r.top,
        }),
        l.size > 0)
      ) {
        let d = a + 1 + c.content.size,
          u = Py(c) ? a + 1 : d;
        i.replaceWith(u + r.tableStart, d + r.tableStart, l);
      }
      (i.setSelection(new Q(i.doc.resolve(a + r.tableStart))), e(i));
    }
    return !0;
  }
  function Fu(t, e) {
    let n = Le(t.schema);
    return OT(({ node: r }) => n[r.type.spec.tableRole])(t, e);
  }
  function OT(t) {
    return (e, n) => {
      let r = e.selection,
        o,
        i;
      if (r instanceof Q) {
        if (r.$anchorCell.pos != r.$headCell.pos) return !1;
        ((o = r.$anchorCell.nodeAfter), (i = r.$anchorCell.pos));
      } else {
        var s;
        if (((o = gT(r.$from)), !o)) return !1;
        i = (s = jr(r.$from)) === null || s === void 0 ? void 0 : s.pos;
      }
      if (o == null || i == null || (o.attrs.colspan == 1 && o.attrs.rowspan == 1)) return !1;
      if (n) {
        let l = o.attrs,
          a = [],
          c = l.colwidth;
        (l.rowspan > 1 && (l = { ...l, rowspan: 1 }), l.colspan > 1 && (l = { ...l, colspan: 1 }));
        let d = Dt(e),
          u = e.tr;
        for (let h = 0; h < d.right - d.left; h++)
          a.push(c ? { ...l, colwidth: c && c[h] ? [c[h]] : null } : l);
        let f;
        for (let h = d.top; h < d.bottom; h++) {
          let p = d.map.positionAt(h, d.left, d.table);
          h == d.top && (p += o.nodeSize);
          for (let m = d.left, g = 0; m < d.right; m++, g++)
            (m == d.left && h == d.top) ||
              u.insert(
                (f = u.mapping.map(p + d.tableStart, 1)),
                t({ node: o, row: h, col: m }).createAndFill(a[g])
              );
        }
        (u.setNodeMarkup(i, t({ node: o, row: d.top, col: d.left }), a[0]),
          r instanceof Q &&
            u.setSelection(new Q(u.doc.resolve(r.$anchorCell.pos), f ? u.doc.resolve(f) : void 0)),
          n(u));
      }
      return !0;
    };
  }
  function n0(t, e) {
    return function (n, r) {
      if (!bt(n)) return !1;
      let o = Wl(n);
      if (o.nodeAfter.attrs[t] === e) return !1;
      if (r) {
        let i = n.tr;
        (n.selection instanceof Q
          ? n.selection.forEachCell((s, l) => {
              s.attrs[t] !== e && i.setNodeMarkup(l, null, { ...s.attrs, [t]: e });
            })
          : i.setNodeMarkup(o.pos, null, { ...o.nodeAfter.attrs, [t]: e }),
          r(i));
      }
      return !0;
    };
  }
  function DT(t) {
    return function (e, n) {
      if (!bt(e)) return !1;
      if (n) {
        let r = Le(e.schema),
          o = Dt(e),
          i = e.tr,
          s = o.map.cellsInRect(
            t == 'column'
              ? { left: o.left, top: 0, right: o.right, bottom: o.map.height }
              : t == 'row'
                ? { left: 0, top: o.top, right: o.map.width, bottom: o.bottom }
                : o
          ),
          l = s.map((a) => o.table.nodeAt(a));
        for (let a = 0; a < s.length; a++)
          l[a].type == r.header_cell && i.setNodeMarkup(o.tableStart + s[a], r.cell, l[a].attrs);
        if (i.steps.length === 0)
          for (let a = 0; a < s.length; a++)
            i.setNodeMarkup(o.tableStart + s[a], r.header_cell, l[a].attrs);
        n(i);
      }
      return !0;
    };
  }
  function _y(t, e, n) {
    let r = e.map.cellsInRect({
      left: 0,
      top: 0,
      right: t == 'row' ? e.map.width : 1,
      bottom: t == 'column' ? e.map.height : 1,
    });
    for (let o = 0; o < r.length; o++) {
      let i = e.table.nodeAt(r[o]);
      if (i && i.type !== n.header_cell) return !1;
    }
    return !0;
  }
  function Kr(t, e) {
    return (
      (e = e || { useDeprecatedLogic: !1 }),
      e.useDeprecatedLogic
        ? DT(t)
        : function (n, r) {
            if (!bt(n)) return !1;
            if (r) {
              let o = Le(n.schema),
                i = Dt(n),
                s = n.tr,
                l = _y('row', i, o),
                a = _y('column', i, o),
                c = (t === 'column' ? l : t === 'row' && a) ? 1 : 0,
                d =
                  t == 'column'
                    ? { left: 0, top: c, right: 1, bottom: i.map.height }
                    : t == 'row'
                      ? { left: c, top: 0, right: i.map.width, bottom: 1 }
                      : i,
                u =
                  t == 'column'
                    ? a
                      ? o.cell
                      : o.header_cell
                    : t == 'row'
                      ? l
                        ? o.cell
                        : o.header_cell
                      : o.cell;
              (i.map.cellsInRect(d).forEach((f) => {
                let h = f + i.tableStart,
                  p = s.doc.nodeAt(h);
                p && s.setNodeMarkup(h, u, p.attrs);
              }),
                r(s));
            }
            return !0;
          }
    );
  }
  var cP = Kr('row', { useDeprecatedLogic: !0 }),
    dP = Kr('column', { useDeprecatedLogic: !0 }),
    r0 = Kr('cell', { useDeprecatedLogic: !0 });
  function RT(t, e) {
    if (e < 0) {
      let n = t.nodeBefore;
      if (n) return t.pos - n.nodeSize;
      for (let r = t.index(-1) - 1, o = t.before(); r >= 0; r--) {
        let i = t.node(-1).child(r),
          s = i.lastChild;
        if (s) return o - 1 - s.nodeSize;
        o -= i.nodeSize;
      }
    } else {
      if (t.index() < t.parent.childCount - 1) return t.pos + t.nodeAfter.nodeSize;
      let n = t.node(-1);
      for (let r = t.indexAfter(-1), o = t.after(); r < n.childCount; r++) {
        let i = n.child(r);
        if (i.childCount) return o + 1;
        o += i.nodeSize;
      }
    }
    return null;
  }
  function Vu(t) {
    return function (e, n) {
      if (!bt(e)) return !1;
      let r = RT(Wl(e), t);
      if (r == null) return !1;
      if (n) {
        let o = e.doc.resolve(r);
        n(e.tr.setSelection(T.between(o, bT(o))).scrollIntoView());
      }
      return !0;
    };
  }
  function o0(t, e) {
    let n = t.selection.$anchor;
    for (let r = n.depth; r > 0; r--)
      if (n.node(r).type.spec.tableRole == 'table')
        return (e && e(t.tr.delete(n.before(r), n.after(r)).scrollIntoView()), !0);
    return !1;
  }
  function zl(t, e) {
    let n = t.selection;
    if (!(n instanceof Q)) return !1;
    if (e) {
      let r = t.tr,
        o = Le(t.schema).cell.createAndFill().content;
      (n.forEachCell((i, s) => {
        i.content.eq(o) ||
          r.replace(r.mapping.map(s + 1), r.mapping.map(s + i.nodeSize - 1), new C(o, 0, 0));
      }),
        r.docChanged && e(r));
    }
    return !0;
  }
  function LT(t) {
    if (t.size === 0) return null;
    let { content: e, openStart: n, openEnd: r } = t;
    for (; e.childCount == 1 && ((n > 0 && r > 0) || e.child(0).type.spec.tableRole == 'table'); )
      (n--, r--, (e = e.child(0).content));
    let o = e.child(0),
      i = o.type.spec.tableRole,
      s = o.type.schema,
      l = [];
    if (i == 'row')
      for (let a = 0; a < e.childCount; a++) {
        let c = e.child(a).content,
          d = a ? 0 : Math.max(0, n - 1),
          u = a < e.childCount - 1 ? 0 : Math.max(0, r - 1);
        ((d || u) && (c = Bu(Le(s).row, new C(c, d, u)).content), l.push(c));
      }
    else if (i == 'cell' || i == 'header_cell')
      l.push(n || r ? Bu(Le(s).row, new C(e, n, r)).content : e);
    else return null;
    return PT(s, l);
  }
  function PT(t, e) {
    let n = [];
    for (let o = 0; o < e.length; o++) {
      let i = e[o];
      for (let s = i.childCount - 1; s >= 0; s--) {
        let { rowspan: l, colspan: a } = i.child(s).attrs;
        for (let c = o; c < o + l; c++) n[c] = (n[c] || 0) + a;
      }
    }
    let r = 0;
    for (let o = 0; o < n.length; o++) r = Math.max(r, n[o]);
    for (let o = 0; o < n.length; o++)
      if ((o >= e.length && e.push(w.empty), n[o] < r)) {
        let i = Le(t).cell.createAndFill(),
          s = [];
        for (let l = n[o]; l < r; l++) s.push(i);
        e[o] = e[o].append(w.from(s));
      }
    return { height: e.length, width: r, rows: e };
  }
  function Bu(t, e) {
    let n = t.createAndFill();
    return new mn(n).replace(0, n.content.size, e).doc;
  }
  function _T({ width: t, height: e, rows: n }, r, o) {
    if (t != r) {
      let i = [],
        s = [];
      for (let l = 0; l < n.length; l++) {
        let a = n[l],
          c = [];
        for (let d = i[l] || 0, u = 0; d < r; u++) {
          let f = a.child(u % a.childCount);
          (d + f.attrs.colspan > r &&
            (f = f.type.createChecked(
              sr(f.attrs, f.attrs.colspan, d + f.attrs.colspan - r),
              f.content
            )),
            c.push(f),
            (d += f.attrs.colspan));
          for (let h = 1; h < f.attrs.rowspan; h++) i[l + h] = (i[l + h] || 0) + f.attrs.colspan;
        }
        s.push(w.from(c));
      }
      ((n = s), (t = r));
    }
    if (e != o) {
      let i = [];
      for (let s = 0, l = 0; s < o; s++, l++) {
        let a = [],
          c = n[l % e];
        for (let d = 0; d < c.childCount; d++) {
          let u = c.child(d);
          (s + u.attrs.rowspan > o &&
            (u = u.type.create(
              { ...u.attrs, rowspan: Math.max(1, o - u.attrs.rowspan) },
              u.content
            )),
            a.push(u));
        }
        i.push(w.from(a));
      }
      ((n = i), (e = o));
    }
    return { width: t, height: e, rows: n };
  }
  function BT(t, e, n, r, o, i, s) {
    let l = t.doc.type.schema,
      a = Le(l),
      c,
      d;
    if (o > e.width)
      for (let u = 0, f = 0; u < e.height; u++) {
        let h = n.child(u);
        f += h.nodeSize;
        let p = [],
          m;
        h.lastChild == null || h.lastChild.type == a.cell
          ? (m = c || (c = a.cell.createAndFill()))
          : (m = d || (d = a.header_cell.createAndFill()));
        for (let g = e.width; g < o; g++) p.push(m);
        t.insert(t.mapping.slice(s).map(f - 1 + r), p);
      }
    if (i > e.height) {
      let u = [];
      for (let p = 0, m = (e.height - 1) * e.width; p < Math.max(e.width, o); p++) {
        let g = p >= e.width ? !1 : n.nodeAt(e.map[m + p]).type == a.header_cell;
        u.push(g ? d || (d = a.header_cell.createAndFill()) : c || (c = a.cell.createAndFill()));
      }
      let f = a.row.create(null, w.from(u)),
        h = [];
      for (let p = e.height; p < i; p++) h.push(f);
      t.insert(t.mapping.slice(s).map(r + n.nodeSize - 2), h);
    }
    return !!(c || d);
  }
  function By(t, e, n, r, o, i, s, l) {
    if (s == 0 || s == e.height) return !1;
    let a = !1;
    for (let c = o; c < i; c++) {
      let d = s * e.width + c,
        u = e.map[d];
      if (e.map[d - e.width] == u) {
        a = !0;
        let f = n.nodeAt(u),
          { top: h, left: p } = e.findCell(u);
        (t.setNodeMarkup(t.mapping.slice(l).map(u + r), null, { ...f.attrs, rowspan: s - h }),
          t.insert(
            t.mapping.slice(l).map(e.positionAt(s, p, n)),
            f.type.createAndFill({ ...f.attrs, rowspan: h + f.attrs.rowspan - s })
          ),
          (c += f.attrs.colspan - 1));
      }
    }
    return a;
  }
  function $y(t, e, n, r, o, i, s, l) {
    if (s == 0 || s == e.width) return !1;
    let a = !1;
    for (let c = o; c < i; c++) {
      let d = c * e.width + s,
        u = e.map[d];
      if (e.map[d - 1] == u) {
        a = !0;
        let f = n.nodeAt(u),
          h = e.colCount(u),
          p = t.mapping.slice(l).map(u + r);
        (t.setNodeMarkup(p, null, sr(f.attrs, s - h, f.attrs.colspan - (s - h))),
          t.insert(p + f.nodeSize, f.type.createAndFill(sr(f.attrs, 0, s - h))),
          (c += f.attrs.rowspan - 1));
      }
    }
    return a;
  }
  function zy(t, e, n, r, o) {
    let i = n ? t.doc.nodeAt(n - 1) : t.doc;
    if (!i) throw new Error('No table found');
    let s = ie.get(i),
      { top: l, left: a } = r,
      c = a + o.width,
      d = l + o.height,
      u = t.tr,
      f = 0;
    function h() {
      if (((i = n ? u.doc.nodeAt(n - 1) : u.doc), !i)) throw new Error('No table found');
      ((s = ie.get(i)), (f = u.mapping.maps.length));
    }
    (BT(u, s, i, n, c, d, f) && h(),
      By(u, s, i, n, a, c, l, f) && h(),
      By(u, s, i, n, a, c, d, f) && h(),
      $y(u, s, i, n, l, d, a, f) && h(),
      $y(u, s, i, n, l, d, c, f) && h());
    for (let p = l; p < d; p++) {
      let m = s.positionAt(p, a, i),
        g = s.positionAt(p, c, i);
      u.replace(
        u.mapping.slice(f).map(m + n),
        u.mapping.slice(f).map(g + n),
        new C(o.rows[p - l], 0, 0)
      );
    }
    (h(),
      u.setSelection(
        new Q(
          u.doc.resolve(n + s.positionAt(l, a, i)),
          u.doc.resolve(n + s.positionAt(d - 1, c - 1, i))
        )
      ),
      e(u));
  }
  var $T = Yo({
    ArrowLeft: Ul('horiz', -1),
    ArrowRight: Ul('horiz', 1),
    ArrowUp: Ul('vert', -1),
    ArrowDown: Ul('vert', 1),
    'Shift-ArrowLeft': Hl('horiz', -1),
    'Shift-ArrowRight': Hl('horiz', 1),
    'Shift-ArrowUp': Hl('vert', -1),
    'Shift-ArrowDown': Hl('vert', 1),
    Backspace: zl,
    'Mod-Backspace': zl,
    Delete: zl,
    'Mod-Delete': zl,
  });
  function Fl(t, e, n) {
    return n.eq(t.selection) ? !1 : (e && e(t.tr.setSelection(n).scrollIntoView()), !0);
  }
  function Ul(t, e) {
    return (n, r, o) => {
      if (!o) return !1;
      let i = n.selection;
      if (i instanceof Q) return Fl(n, r, D.near(i.$headCell, e));
      if (t != 'horiz' && !i.empty) return !1;
      let s = i0(o, t, e);
      if (s == null) return !1;
      if (t == 'horiz') return Fl(n, r, D.near(n.doc.resolve(i.head + e), e));
      {
        let l = n.doc.resolve(s),
          a = Wy(l, t, e),
          c;
        return (
          a
            ? (c = D.near(a, 1))
            : e < 0
              ? (c = D.near(n.doc.resolve(l.before(-1)), -1))
              : (c = D.near(n.doc.resolve(l.after(-1)), 1)),
          Fl(n, r, c)
        );
      }
    };
  }
  function Hl(t, e) {
    return (n, r, o) => {
      if (!o) return !1;
      let i = n.selection,
        s;
      if (i instanceof Q) s = i;
      else {
        let a = i0(o, t, e);
        if (a == null) return !1;
        s = new Q(n.doc.resolve(a));
      }
      let l = Wy(s.$headCell, t, e);
      return l ? Fl(n, r, new Q(s.$anchorCell, l)) : !1;
    };
  }
  function zT(t, e) {
    let n = t.state.doc,
      r = jr(n.resolve(e));
    return r ? (t.dispatch(t.state.tr.setSelection(new Q(r))), !0) : !1;
  }
  function UT(t, e, n) {
    if (!bt(t.state)) return !1;
    let r = LT(n),
      o = t.state.selection;
    if (o instanceof Q) {
      r || (r = { width: 1, height: 1, rows: [w.from(Bu(Le(t.state.schema).cell, n))] });
      let i = o.$anchorCell.node(-1),
        s = o.$anchorCell.start(-1),
        l = ie.get(i).rectBetween(o.$anchorCell.pos - s, o.$headCell.pos - s);
      return (
        (r = _T(r, l.right - l.left, l.bottom - l.top)),
        zy(t.state, t.dispatch, s, l, r),
        !0
      );
    } else if (r) {
      let i = Wl(t.state),
        s = i.start(-1);
      return (zy(t.state, t.dispatch, s, ie.get(i.node(-1)).findCell(i.pos - s), r), !0);
    } else return !1;
  }
  function HT(t, e) {
    var n;
    if (e.ctrlKey || e.metaKey) return;
    let r = Uy(t, e.target),
      o;
    if (e.shiftKey && t.state.selection instanceof Q)
      (i(t.state.selection.$anchorCell, e), e.preventDefault());
    else if (
      e.shiftKey &&
      r &&
      (o = jr(t.state.selection.$anchor)) != null &&
      ((n = Ru(t, e)) === null || n === void 0 ? void 0 : n.pos) != o.pos
    )
      (i(o, e), e.preventDefault());
    else if (!r) return;
    function i(a, c) {
      let d = Ru(t, c),
        u = vn.getState(t.state) == null;
      if (!d || !zu(a, d))
        if (u) d = a;
        else return;
      let f = new Q(a, d);
      if (u || !t.state.selection.eq(f)) {
        let h = t.state.tr.setSelection(f);
        (u && h.setMeta(vn, a.pos), t.dispatch(h));
      }
    }
    function s() {
      (t.root.removeEventListener('mouseup', s),
        t.root.removeEventListener('dragstart', s),
        t.root.removeEventListener('mousemove', l),
        vn.getState(t.state) != null && t.dispatch(t.state.tr.setMeta(vn, -1)));
    }
    function l(a) {
      let c = a,
        d = vn.getState(t.state),
        u;
      if (d != null) u = t.state.doc.resolve(d);
      else if (Uy(t, c.target) != r && ((u = Ru(t, e)), !u)) return s();
      u && i(u, c);
    }
    (t.root.addEventListener('mouseup', s),
      t.root.addEventListener('dragstart', s),
      t.root.addEventListener('mousemove', l));
  }
  function i0(t, e, n) {
    if (!(t.state.selection instanceof T)) return null;
    let { $head: r } = t.state.selection;
    for (let o = r.depth - 1; o >= 0; o--) {
      let i = r.node(o);
      if ((n < 0 ? r.index(o) : r.indexAfter(o)) != (n < 0 ? 0 : i.childCount)) return null;
      if (i.type.spec.tableRole == 'cell' || i.type.spec.tableRole == 'header_cell') {
        let s = r.before(o),
          l = e == 'vert' ? (n > 0 ? 'down' : 'up') : n > 0 ? 'right' : 'left';
        return t.endOfTextblock(l) ? s : null;
      }
    }
    return null;
  }
  function Uy(t, e) {
    for (; e && e != t.dom; e = e.parentNode)
      if (e.nodeName == 'TD' || e.nodeName == 'TH') return e;
    return null;
  }
  function Ru(t, e) {
    let n = t.posAtCoords({ left: e.clientX, top: e.clientY });
    if (!n) return null;
    let r = n.inside >= 0 ? n.inside : n.pos;
    return jr(t.state.doc.resolve(r));
  }
  var FT = class {
    constructor(t, e) {
      ((this.node = t),
        (this.defaultCellMinWidth = e),
        (this.dom = document.createElement('div')),
        (this.dom.className = 'tableWrapper'),
        (this.table = this.dom.appendChild(document.createElement('table'))),
        this.table.style.setProperty('--default-cell-min-width', `${e}px`),
        (this.colgroup = this.table.appendChild(document.createElement('colgroup'))),
        $u(t, this.colgroup, this.table, e),
        (this.contentDOM = this.table.appendChild(document.createElement('tbody'))));
    }
    update(t) {
      return t.type != this.node.type
        ? !1
        : ((this.node = t), $u(t, this.colgroup, this.table, this.defaultCellMinWidth), !0);
    }
    ignoreMutation(t) {
      return t.type == 'attributes' && (t.target == this.table || this.colgroup.contains(t.target));
    }
  };
  function $u(t, e, n, r, o, i) {
    let s = 0,
      l = !0,
      a = e.firstChild,
      c = t.firstChild;
    if (c) {
      for (let u = 0, f = 0; u < c.childCount; u++) {
        let { colspan: h, colwidth: p } = c.child(u).attrs;
        for (let m = 0; m < h; m++, f++) {
          let g = o == f ? i : p && p[m],
            y = g ? g + 'px' : '';
          if (((s += g || r), g || (l = !1), a))
            (a.style.width != y && (a.style.width = y), (a = a.nextSibling));
          else {
            let b = document.createElement('col');
            ((b.style.width = y), e.appendChild(b));
          }
        }
      }
      for (; a; ) {
        var d;
        let u = a.nextSibling;
        ((d = a.parentNode) === null || d === void 0 || d.removeChild(a), (a = u));
      }
      l
        ? ((n.style.width = s + 'px'), (n.style.minWidth = ''))
        : ((n.style.width = ''), (n.style.minWidth = s + 'px'));
    }
  }
  var tt = new I('tableColumnResizing');
  function s0({
    handleWidth: t = 5,
    cellMinWidth: e = 25,
    defaultCellMinWidth: n = 100,
    View: r = FT,
    lastColumnResizable: o = !0,
  } = {}) {
    let i = new E({
      key: tt,
      state: {
        init(s, l) {
          var a;
          let c =
              (a = i.spec) === null || a === void 0 || (a = a.props) === null || a === void 0
                ? void 0
                : a.nodeViews,
            d = Le(l.schema).table.name;
          return (r && c && (c[d] = (u, f) => new r(u, n, f)), new VT(-1, !1));
        },
        apply(s, l) {
          return l.apply(s);
        },
      },
      props: {
        attributes: (s) => {
          let l = tt.getState(s);
          return l && l.activeHandle > -1 ? { class: 'resize-cursor' } : {};
        },
        handleDOMEvents: {
          mousemove: (s, l) => {
            WT(s, l, t, o);
          },
          mouseleave: (s) => {
            jT(s);
          },
          mousedown: (s, l) => {
            KT(s, l, e, n);
          },
        },
        decorations: (s) => {
          let l = tt.getState(s);
          if (l && l.activeHandle > -1) return XT(s, l.activeHandle);
        },
        nodeViews: {},
      },
    });
    return i;
  }
  var VT = class Vl {
    constructor(e, n) {
      ((this.activeHandle = e), (this.dragging = n));
    }
    apply(e) {
      let n = this,
        r = e.getMeta(tt);
      if (r && r.setHandle != null) return new Vl(r.setHandle, !1);
      if (r && r.setDragging !== void 0) return new Vl(n.activeHandle, r.setDragging);
      if (n.activeHandle > -1 && e.docChanged) {
        let o = e.mapping.map(n.activeHandle, -1);
        return (_u(e.doc.resolve(o)) || (o = -1), new Vl(o, n.dragging));
      }
      return n;
    }
  };
  function WT(t, e, n, r) {
    if (!t.editable) return;
    let o = tt.getState(t.state);
    if (o && !o.dragging) {
      let i = YT(e.target),
        s = -1;
      if (i) {
        let { left: l, right: a } = i.getBoundingClientRect();
        e.clientX - l <= n
          ? (s = Hy(t, e, 'left', n))
          : a - e.clientX <= n && (s = Hy(t, e, 'right', n));
      }
      if (s != o.activeHandle) {
        if (!r && s !== -1) {
          let l = t.state.doc.resolve(s),
            a = l.node(-1),
            c = ie.get(a),
            d = l.start(-1);
          if (c.colCount(l.pos - d) + l.nodeAfter.attrs.colspan - 1 == c.width - 1) return;
        }
        l0(t, s);
      }
    }
  }
  function jT(t) {
    if (!t.editable) return;
    let e = tt.getState(t.state);
    e && e.activeHandle > -1 && !e.dragging && l0(t, -1);
  }
  function KT(t, e, n, r) {
    var o;
    if (!t.editable) return !1;
    let i = (o = t.dom.ownerDocument.defaultView) !== null && o !== void 0 ? o : window,
      s = tt.getState(t.state);
    if (!s || s.activeHandle == -1 || s.dragging) return !1;
    let l = t.state.doc.nodeAt(s.activeHandle),
      a = qT(t, s.activeHandle, l.attrs);
    t.dispatch(t.state.tr.setMeta(tt, { setDragging: { startX: e.clientX, startWidth: a } }));
    function c(u) {
      (i.removeEventListener('mouseup', c), i.removeEventListener('mousemove', d));
      let f = tt.getState(t.state);
      f?.dragging &&
        (JT(t, f.activeHandle, Fy(f.dragging, u, n)),
        t.dispatch(t.state.tr.setMeta(tt, { setDragging: null })));
    }
    function d(u) {
      if (!u.which) return c(u);
      let f = tt.getState(t.state);
      if (f && f.dragging) {
        let h = Fy(f.dragging, u, n);
        Vy(t, f.activeHandle, h, r);
      }
    }
    return (
      Vy(t, s.activeHandle, a, r),
      i.addEventListener('mouseup', c),
      i.addEventListener('mousemove', d),
      e.preventDefault(),
      !0
    );
  }
  function qT(t, e, { colspan: n, colwidth: r }) {
    let o = r && r[r.length - 1];
    if (o) return o;
    let i = t.domAtPos(e),
      s = i.node.childNodes[i.offset].offsetWidth,
      l = n;
    if (r) for (let a = 0; a < n; a++) r[a] && ((s -= r[a]), l--);
    return s / l;
  }
  function YT(t) {
    for (; t && t.nodeName != 'TD' && t.nodeName != 'TH'; )
      t = t.classList && t.classList.contains('ProseMirror') ? null : t.parentNode;
    return t;
  }
  function Hy(t, e, n, r) {
    let o = n == 'right' ? -r : r,
      i = t.posAtCoords({ left: e.clientX + o, top: e.clientY });
    if (!i) return -1;
    let { pos: s } = i,
      l = jr(t.state.doc.resolve(s));
    if (!l) return -1;
    if (n == 'right') return l.pos;
    let a = ie.get(l.node(-1)),
      c = l.start(-1),
      d = a.map.indexOf(l.pos - c);
    return d % a.width == 0 ? -1 : c + a.map[d - 1];
  }
  function Fy(t, e, n) {
    let r = e.clientX - t.startX;
    return Math.max(n, t.startWidth + r);
  }
  function l0(t, e) {
    t.dispatch(t.state.tr.setMeta(tt, { setHandle: e }));
  }
  function JT(t, e, n) {
    let r = t.state.doc.resolve(e),
      o = r.node(-1),
      i = ie.get(o),
      s = r.start(-1),
      l = i.colCount(r.pos - s) + r.nodeAfter.attrs.colspan - 1,
      a = t.state.tr;
    for (let c = 0; c < i.height; c++) {
      let d = c * i.width + l;
      if (c && i.map[d] == i.map[d - i.width]) continue;
      let u = i.map[d],
        f = o.nodeAt(u).attrs,
        h = f.colspan == 1 ? 0 : l - i.colCount(u);
      if (f.colwidth && f.colwidth[h] == n) continue;
      let p = f.colwidth ? f.colwidth.slice() : GT(f.colspan);
      ((p[h] = n), a.setNodeMarkup(s + u, null, { ...f, colwidth: p }));
    }
    a.docChanged && t.dispatch(a);
  }
  function Vy(t, e, n, r) {
    let o = t.state.doc.resolve(e),
      i = o.node(-1),
      s = o.start(-1),
      l = ie.get(i).colCount(o.pos - s) + o.nodeAfter.attrs.colspan - 1,
      a = t.domAtPos(o.start(-1)).node;
    for (; a && a.nodeName != 'TABLE'; ) a = a.parentNode;
    a && $u(i, a.firstChild, a, r, l, n);
  }
  function GT(t) {
    return Array(t).fill(0);
  }
  function XT(t, e) {
    let n = [],
      r = t.doc.resolve(e),
      o = r.node(-1);
    if (!o) return W.empty;
    let i = ie.get(o),
      s = r.start(-1),
      l = i.colCount(r.pos - s) + r.nodeAfter.attrs.colspan - 1;
    for (let c = 0; c < i.height; c++) {
      let d = l + c * i.width;
      if (
        (l == i.width - 1 || i.map[d] != i.map[d + 1]) &&
        (c == 0 || i.map[d] != i.map[d - i.width])
      ) {
        var a;
        let u = i.map[d],
          f = s + u + o.nodeAt(u).nodeSize - 1,
          h = document.createElement('div');
        ((h.className = 'column-resize-handle'),
          !((a = tt.getState(t)) === null || a === void 0) &&
            a.dragging &&
            n.push(
              K.node(s + u, s + u + o.nodeAt(u).nodeSize, { class: 'column-resize-dragging' })
            ),
          n.push(K.widget(f, h)));
      }
    }
    return W.create(t.doc, n);
  }
  function a0({ allowTableNodeSelection: t = !1 } = {}) {
    return new E({
      key: vn,
      state: {
        init() {
          return null;
        },
        apply(e, n) {
          let r = e.getMeta(vn);
          if (r != null) return r == -1 ? null : r;
          if (n == null || !e.docChanged) return n;
          let { deleted: o, pos: i } = e.mapping.mapResult(n);
          return o ? null : i;
        },
      },
      props: {
        decorations: kT,
        handleDOMEvents: { mousedown: HT },
        createSelectionBetween(e) {
          return vn.getState(e.state) != null ? e.state.selection : null;
        },
        handleTripleClick: zT,
        handleKeyDown: $T,
        handlePaste: UT,
      },
      appendTransaction(e, n, r) {
        return MT(r, Uu(r, n), t);
      },
    });
  }
  var di = z.create({
      name: 'tableCell',
      addOptions() {
        return { HTMLAttributes: {} };
      },
      content: 'block+',
      addAttributes() {
        return {
          colspan: { default: 1 },
          rowspan: { default: 1 },
          colwidth: {
            default: null,
            parseHTML: (t) => {
              var e, n;
              let r = t.getAttribute('colwidth'),
                o = r ? r.split(',').map((i) => parseInt(i, 10)) : null;
              if (!o) {
                let i =
                    (e = t.closest('table')) == null
                      ? void 0
                      : e.querySelectorAll('colgroup > col'),
                  s = Array.from(
                    ((n = t.parentElement) == null ? void 0 : n.children) || []
                  ).indexOf(t);
                if (s && s > -1 && i && i[s]) {
                  let l = i[s].getAttribute('width');
                  return l ? [parseInt(l, 10)] : null;
                }
              }
              return o;
            },
          },
        };
      },
      tableRole: 'cell',
      isolating: !0,
      parseHTML() {
        return [{ tag: 'td' }];
      },
      renderHTML({ HTMLAttributes: t }) {
        return ['td', L(this.options.HTMLAttributes, t), 0];
      },
    }),
    ui = z.create({
      name: 'tableHeader',
      addOptions() {
        return { HTMLAttributes: {} };
      },
      content: 'block+',
      addAttributes() {
        return {
          colspan: { default: 1 },
          rowspan: { default: 1 },
          colwidth: {
            default: null,
            parseHTML: (t) => {
              let e = t.getAttribute('colwidth');
              return e ? e.split(',').map((r) => parseInt(r, 10)) : null;
            },
          },
        };
      },
      tableRole: 'header_cell',
      isolating: !0,
      parseHTML() {
        return [{ tag: 'th' }];
      },
      renderHTML({ HTMLAttributes: t }) {
        return ['th', L(this.options.HTMLAttributes, t), 0];
      },
    }),
    fi = z.create({
      name: 'tableRow',
      addOptions() {
        return { HTMLAttributes: {} };
      },
      content: '(tableCell | tableHeader)*',
      tableRole: 'row',
      parseHTML() {
        return [{ tag: 'tr' }];
      },
      renderHTML({ HTMLAttributes: t }) {
        return ['tr', L(this.options.HTMLAttributes, t), 0];
      },
    });
  function Wu(t, e) {
    return e ? ['width', `${Math.max(e, t)}px`] : ['min-width', `${t}px`];
  }
  function c0(t, e, n, r, o, i) {
    var s;
    let l = 0,
      a = !0,
      c = e.firstChild,
      d = t.firstChild;
    if (d !== null)
      for (let f = 0, h = 0; f < d.childCount; f += 1) {
        let { colspan: p, colwidth: m } = d.child(f).attrs;
        for (let g = 0; g < p; g += 1, h += 1) {
          let y = o === h ? i : m && m[g],
            b = y ? `${y}px` : '';
          if (((l += y || r), y || (a = !1), c)) {
            if (c.style.width !== b) {
              let [x, M] = Wu(r, y);
              c.style.setProperty(x, M);
            }
            c = c.nextSibling;
          } else {
            let x = document.createElement('col'),
              [M, S] = Wu(r, y);
            (x.style.setProperty(M, S), e.appendChild(x));
          }
        }
      }
    for (; c; ) {
      let f = c.nextSibling;
      ((s = c.parentNode) == null || s.removeChild(c), (c = f));
    }
    let u = t.attrs.style && typeof t.attrs.style == 'string' && /\bwidth\s*:/i.test(t.attrs.style);
    a && !u
      ? ((n.style.width = `${l}px`), (n.style.minWidth = ''))
      : ((n.style.width = ''), (n.style.minWidth = `${l}px`));
  }
  var QT = class {
    constructor(t, e) {
      ((this.node = t),
        (this.cellMinWidth = e),
        (this.dom = document.createElement('div')),
        (this.dom.className = 'tableWrapper'),
        (this.table = this.dom.appendChild(document.createElement('table'))),
        t.attrs.style && (this.table.style.cssText = t.attrs.style),
        (this.colgroup = this.table.appendChild(document.createElement('colgroup'))),
        c0(t, this.colgroup, this.table, e),
        (this.contentDOM = this.table.appendChild(document.createElement('tbody'))));
    }
    update(t) {
      return t.type !== this.node.type
        ? !1
        : ((this.node = t), c0(t, this.colgroup, this.table, this.cellMinWidth), !0);
    }
    ignoreMutation(t) {
      let e = t.target,
        n = this.dom.contains(e),
        r = this.contentDOM.contains(e);
      return !!(
        n &&
        !r &&
        (t.type === 'attributes' || t.type === 'childList' || t.type === 'characterData')
      );
    }
  };
  function ZT(t, e, n, r) {
    let o = 0,
      i = !0,
      s = [],
      l = t.firstChild;
    if (!l) return {};
    for (let u = 0, f = 0; u < l.childCount; u += 1) {
      let { colspan: h, colwidth: p } = l.child(u).attrs;
      for (let m = 0; m < h; m += 1, f += 1) {
        let g = n === f ? r : p && p[m];
        ((o += g || e), g || (i = !1));
        let [y, b] = Wu(e, g);
        s.push(['col', { style: `${y}: ${b}` }]);
      }
    }
    let a = i ? `${o}px` : '',
      c = i ? '' : `${o}px`;
    return { colgroup: ['colgroup', {}, ...s], tableWidth: a, tableMinWidth: c };
  }
  function d0(t, e) {
    return e ? t.createChecked(null, e) : t.createAndFill();
  }
  function ev(t) {
    if (t.cached.tableNodeTypes) return t.cached.tableNodeTypes;
    let e = {};
    return (
      Object.keys(t.nodes).forEach((n) => {
        let r = t.nodes[n];
        r.spec.tableRole && (e[r.spec.tableRole] = r);
      }),
      (t.cached.tableNodeTypes = e),
      e
    );
  }
  function tv(t, e, n, r, o) {
    let i = ev(t),
      s = [],
      l = [];
    for (let c = 0; c < n; c += 1) {
      let d = d0(i.cell, o);
      if ((d && l.push(d), r)) {
        let u = d0(i.header_cell, o);
        u && s.push(u);
      }
    }
    let a = [];
    for (let c = 0; c < e; c += 1) a.push(i.row.createChecked(null, r && c === 0 ? s : l));
    return i.table.createChecked(null, a);
  }
  function nv(t) {
    return t instanceof Q;
  }
  var jl = ({ editor: t }) => {
      let { selection: e } = t.state;
      if (!nv(e)) return !1;
      let n = 0,
        r = zd(e.ranges[0].$from, (i) => i.type.name === 'table');
      return (
        r?.node.descendants((i) => {
          if (i.type.name === 'table') return !1;
          ['tableCell', 'tableHeader'].includes(i.type.name) && (n += 1);
        }),
        n === e.ranges.length ? (t.commands.deleteTable(), !0) : !1
      );
    },
    rv = '';
  function ov(t) {
    return (t || '').replace(/\s+/g, ' ').trim();
  }
  function iv(t, e, n = {}) {
    var r;
    let o = (r = n.cellLineSeparator) != null ? r : rv;
    if (!t || !t.content || t.content.length === 0) return '';
    let i = [];
    t.content.forEach((p) => {
      let m = [];
      (p.content &&
        p.content.forEach((g) => {
          let y = '';
          g.content && Array.isArray(g.content) && g.content.length > 1
            ? (y = g.content.map((S) => e.renderChildren(S)).join(o))
            : (y = g.content ? e.renderChildren(g.content) : '');
          let b = ov(y),
            x = g.type === 'tableHeader';
          m.push({ text: b, isHeader: x });
        }),
        i.push(m));
    });
    let s = i.reduce((p, m) => Math.max(p, m.length), 0);
    if (s === 0) return '';
    let l = new Array(s).fill(0);
    i.forEach((p) => {
      var m;
      for (let g = 0; g < s; g += 1) {
        let b = (((m = p[g]) == null ? void 0 : m.text) || '').length;
        (b > l[g] && (l[g] = b), l[g] < 3 && (l[g] = 3));
      }
    });
    let a = (p, m) => p + ' '.repeat(Math.max(0, m - p.length)),
      c = i[0],
      d = c.some((p) => p.isHeader),
      u = `
`,
      f = new Array(s).fill(0).map((p, m) => (d && c[m] && c[m].text) || '');
    return (
      (u += `| ${f.map((p, m) => a(p, l[m])).join(' | ')} |
`),
      (u += `| ${l.map((p) => '-'.repeat(Math.max(3, p))).join(' | ')} |
`),
      (d ? i.slice(1) : i).forEach((p) => {
        u += `| ${new Array(s)
          .fill(0)
          .map((m, g) => a((p[g] && p[g].text) || '', l[g]))
          .join(' | ')} |
`;
      }),
      u
    );
  }
  var sv = iv,
    ju = z.create({
      name: 'table',
      addOptions() {
        return {
          HTMLAttributes: {},
          resizable: !1,
          renderWrapper: !1,
          handleWidth: 5,
          cellMinWidth: 25,
          View: QT,
          lastColumnResizable: !0,
          allowTableNodeSelection: !1,
        };
      },
      content: 'tableRow+',
      tableRole: 'table',
      isolating: !0,
      group: 'block',
      parseHTML() {
        return [{ tag: 'table' }];
      },
      renderHTML({ node: t, HTMLAttributes: e }) {
        let { colgroup: n, tableWidth: r, tableMinWidth: o } = ZT(t, this.options.cellMinWidth),
          i = e.style;
        function s() {
          return i || (r ? `width: ${r}` : `min-width: ${o}`);
        }
        let l = ['table', L(this.options.HTMLAttributes, e, { style: s() }), n, ['tbody', 0]];
        return this.options.renderWrapper ? ['div', { class: 'tableWrapper' }, l] : l;
      },
      parseMarkdown: (t, e) => {
        let n = [];
        if (t.header) {
          let r = [];
          (t.header.forEach((o) => {
            r.push(
              e.createNode('tableHeader', {}, [
                { type: 'paragraph', content: e.parseInline(o.tokens) },
              ])
            );
          }),
            n.push(e.createNode('tableRow', {}, r)));
        }
        return (
          t.rows &&
            t.rows.forEach((r) => {
              let o = [];
              (r.forEach((i) => {
                o.push(
                  e.createNode('tableCell', {}, [
                    { type: 'paragraph', content: e.parseInline(i.tokens) },
                  ])
                );
              }),
                n.push(e.createNode('tableRow', {}, o)));
            }),
          e.createNode('table', void 0, n)
        );
      },
      renderMarkdown: (t, e) => sv(t, e),
      addCommands() {
        return {
          insertTable:
            ({ rows: t = 3, cols: e = 3, withHeaderRow: n = !0 } = {}) =>
            ({ tr: r, dispatch: o, editor: i }) => {
              let s = tv(i.schema, t, e, n);
              if (o) {
                let l = r.selection.from + 1;
                r.replaceSelectionWith(s)
                  .scrollIntoView()
                  .setSelection(T.near(r.doc.resolve(l)));
              }
              return !0;
            },
          addColumnBefore:
            () =>
            ({ state: t, dispatch: e }) =>
              Jy(t, e),
          addColumnAfter:
            () =>
            ({ state: t, dispatch: e }) =>
              Gy(t, e),
          deleteColumn:
            () =>
            ({ state: t, dispatch: e }) =>
              Xy(t, e),
          addRowBefore:
            () =>
            ({ state: t, dispatch: e }) =>
              Zy(t, e),
          addRowAfter:
            () =>
            ({ state: t, dispatch: e }) =>
              e0(t, e),
          deleteRow:
            () =>
            ({ state: t, dispatch: e }) =>
              t0(t, e),
          deleteTable:
            () =>
            ({ state: t, dispatch: e }) =>
              o0(t, e),
          mergeCells:
            () =>
            ({ state: t, dispatch: e }) =>
              Hu(t, e),
          splitCell:
            () =>
            ({ state: t, dispatch: e }) =>
              Fu(t, e),
          toggleHeaderColumn:
            () =>
            ({ state: t, dispatch: e }) =>
              Kr('column')(t, e),
          toggleHeaderRow:
            () =>
            ({ state: t, dispatch: e }) =>
              Kr('row')(t, e),
          toggleHeaderCell:
            () =>
            ({ state: t, dispatch: e }) =>
              r0(t, e),
          mergeOrSplit:
            () =>
            ({ state: t, dispatch: e }) =>
              Hu(t, e) ? !0 : Fu(t, e),
          setCellAttribute:
            (t, e) =>
            ({ state: n, dispatch: r }) =>
              n0(t, e)(n, r),
          goToNextCell:
            () =>
            ({ state: t, dispatch: e }) =>
              Vu(1)(t, e),
          goToPreviousCell:
            () =>
            ({ state: t, dispatch: e }) =>
              Vu(-1)(t, e),
          fixTables:
            () =>
            ({ state: t, dispatch: e }) => (e && Uu(t), !0),
          setCellSelection:
            (t) =>
            ({ tr: e, dispatch: n }) => {
              if (n) {
                let r = Q.create(e.doc, t.anchorCell, t.headCell);
                e.setSelection(r);
              }
              return !0;
            },
        };
      },
      addKeyboardShortcuts() {
        return {
          Tab: () =>
            this.editor.commands.goToNextCell()
              ? !0
              : this.editor.can().addRowAfter()
                ? this.editor.chain().addRowAfter().goToNextCell().run()
                : !1,
          'Shift-Tab': () => this.editor.commands.goToPreviousCell(),
          Backspace: jl,
          'Mod-Backspace': jl,
          Delete: jl,
          'Mod-Delete': jl,
        };
      },
      addProseMirrorPlugins() {
        return [
          ...(this.options.resizable && this.editor.isEditable
            ? [
                s0({
                  handleWidth: this.options.handleWidth,
                  cellMinWidth: this.options.cellMinWidth,
                  defaultCellMinWidth: this.options.cellMinWidth,
                  View: this.options.View,
                  lastColumnResizable: this.options.lastColumnResizable,
                }),
              ]
            : []),
          a0({ allowTableNodeSelection: this.options.allowTableNodeSelection }),
        ];
      },
      extendNodeSchema(t) {
        let e = { name: t.name, options: t.options, storage: t.storage };
        return { tableRole: q(R(t, 'tableRole', e)) };
      },
    }),
    TP = B.create({
      name: 'tableKit',
      addExtensions() {
        let t = [];
        return (
          this.options.table !== !1 && t.push(ju.configure(this.options.table)),
          this.options.tableCell !== !1 && t.push(di.configure(this.options.tableCell)),
          this.options.tableHeader !== !1 && t.push(ui.configure(this.options.tableHeader)),
          this.options.tableRow !== !1 && t.push(fi.configure(this.options.tableRow)),
          t
        );
      },
    });
  var Pe = () => new Map(),
    Kl = (t) => {
      let e = Pe();
      return (
        t.forEach((n, r) => {
          e.set(r, n);
        }),
        e
      );
    },
    ft = (t, e, n) => {
      let r = t.get(e);
      return (r === void 0 && t.set(e, (r = n())), r);
    },
    u0 = (t, e) => {
      let n = [];
      for (let [r, o] of t) n.push(e(o, r));
      return n;
    },
    f0 = (t, e) => {
      for (let [n, r] of t) if (e(r, n)) return !0;
      return !1;
    };
  var wt = () => new Set();
  var Yl = (t) => t[t.length - 1];
  var h0 = (t, e) => {
      for (let n = 0; n < e.length; n++) t.push(e[n]);
    },
    Rt = Array.from,
    Jl = (t, e) => {
      for (let n = 0; n < t.length; n++) if (!e(t[n], n, t)) return !1;
      return !0;
    },
    hi = (t, e) => {
      for (let n = 0; n < t.length; n++) if (e(t[n], n, t)) return !0;
      return !1;
    };
  var p0 = (t, e) => {
    let n = new Array(t);
    for (let r = 0; r < t; r++) n[r] = e(r, n);
    return n;
  };
  var rn = Array.isArray;
  var mi = class {
    constructor() {
      this._observers = Pe();
    }
    on(e, n) {
      return (ft(this._observers, e, wt).add(n), n);
    }
    once(e, n) {
      let r = (...o) => {
        (this.off(e, r), n(...o));
      };
      this.on(e, r);
    }
    off(e, n) {
      let r = this._observers.get(e);
      r !== void 0 && (r.delete(n), r.size === 0 && this._observers.delete(e));
    }
    emit(e, n) {
      return Rt((this._observers.get(e) || Pe()).values()).forEach((r) => r(...n));
    }
    destroy() {
      this._observers = Pe();
    }
  };
  var Te = Math.floor;
  var lr = Math.abs;
  var on = (t, e) => (t < e ? t : e),
    ht = (t, e) => (t > e ? t : e),
    HP = Number.isNaN;
  var Gl = (t) => (t !== 0 ? t < 0 : 1 / t < 0);
  var Yr = Number.MAX_SAFE_INTEGER,
    Ku = Number.MIN_SAFE_INTEGER,
    FP = 1 << 31;
  var m0 = Number.isInteger || ((t) => typeof t == 'number' && isFinite(t) && Te(t) === t),
    VP = Number.isNaN,
    WP = Number.parseInt;
  var gi = String.fromCharCode,
    lv = String.fromCodePoint,
    jP = gi(65535),
    av = (t) => t.toLowerCase(),
    cv = /^\s*/g,
    dv = (t) => t.replace(cv, ''),
    uv = /([A-Z])/g,
    Yu = (t, e) => dv(t.replace(uv, (n) => `${e}${av(n)}`));
  var fv = (t) => {
      let e = unescape(encodeURIComponent(t)),
        n = e.length,
        r = new Uint8Array(n);
      for (let o = 0; o < n; o++) r[o] = e.codePointAt(o);
      return r;
    },
    Gr = typeof TextEncoder < 'u' ? new TextEncoder() : null,
    hv = (t) => Gr.encode(t),
    g0 = Gr ? hv : fv;
  var Jr = typeof TextDecoder > 'u' ? null : new TextDecoder('utf-8', { fatal: !0, ignoreBOM: !0 });
  Jr && Jr.decode(new Uint8Array()).length === 1 && (Jr = null);
  var y0 = (t, e) => p0(e, () => t).join('');
  var cr = class {
      constructor() {
        ((this.cpos = 0), (this.cbuf = new Uint8Array(100)), (this.bufs = []));
      }
    },
    Zr = () => new cr(),
    S0 = (t) => {
      let e = Zr();
      return (t(e), pt(e));
    },
    pv = (t) => {
      let e = t.cpos;
      for (let n = 0; n < t.bufs.length; n++) e += t.bufs[n].length;
      return e;
    };
  var pt = (t) => {
      let e = new Uint8Array(pv(t)),
        n = 0;
      for (let r = 0; r < t.bufs.length; r++) {
        let o = t.bufs[r];
        (e.set(o, n), (n += o.length));
      }
      return (e.set(new Uint8Array(t.cbuf.buffer, 0, t.cpos), n), e);
    },
    mv = (t, e) => {
      let n = t.cbuf.length;
      n - t.cpos < e &&
        (t.bufs.push(new Uint8Array(t.cbuf.buffer, 0, t.cpos)),
        (t.cbuf = new Uint8Array(ht(n, e) * 2)),
        (t.cpos = 0));
    },
    xe = (t, e) => {
      let n = t.cbuf.length;
      (t.cpos === n && (t.bufs.push(t.cbuf), (t.cbuf = new Uint8Array(n * 2)), (t.cpos = 0)),
        (t.cbuf[t.cpos++] = e));
    };
  var Ql = xe;
  var F = (t, e) => {
      for (; e > 127; ) (xe(t, 128 | (127 & e)), (e = Te(e / 128)));
      xe(t, 127 & e);
    },
    Zl = (t, e) => {
      let n = Gl(e);
      for (
        n && (e = -e), xe(t, (e > 63 ? 128 : 0) | (n ? 64 : 0) | (63 & e)), e = Te(e / 64);
        e > 0;
      )
        (xe(t, (e > 127 ? 128 : 0) | (127 & e)), (e = Te(e / 128)));
    },
    Ju = new Uint8Array(3e4),
    gv = Ju.length / 3,
    yv = (t, e) => {
      if (e.length < gv) {
        let n = Gr.encodeInto(e, Ju).written || 0;
        F(t, n);
        for (let r = 0; r < n; r++) xe(t, Ju[r]);
      } else Je(t, g0(e));
    },
    bv = (t, e) => {
      let n = unescape(encodeURIComponent(e)),
        r = n.length;
      F(t, r);
      for (let o = 0; o < r; o++) xe(t, n.codePointAt(o));
    },
    dr = Gr && Gr.encodeInto ? yv : bv;
  var wi = (t, e) => {
      let n = t.cbuf.length,
        r = t.cpos,
        o = on(n - r, e.length),
        i = e.length - o;
      (t.cbuf.set(e.subarray(0, o), r),
        (t.cpos += o),
        i > 0 &&
          (t.bufs.push(t.cbuf),
          (t.cbuf = new Uint8Array(ht(n * 2, i))),
          t.cbuf.set(e.subarray(o)),
          (t.cpos = i)));
    },
    Je = (t, e) => {
      (F(t, e.byteLength), wi(t, e));
    },
    Gu = (t, e) => {
      mv(t, e);
      let n = new DataView(t.cbuf.buffer, t.cpos, e);
      return ((t.cpos += e), n);
    },
    wv = (t, e) => Gu(t, 4).setFloat32(0, e, !1),
    xv = (t, e) => Gu(t, 8).setFloat64(0, e, !1),
    kv = (t, e) => Gu(t, 8).setBigInt64(0, e, !1);
  var w0 = new DataView(new ArrayBuffer(4)),
    Sv = (t) => (w0.setFloat32(0, t), w0.getFloat32(0) === t),
    En = (t, e) => {
      switch (typeof e) {
        case 'string':
          (xe(t, 119), dr(t, e));
          break;
        case 'number':
          m0(e) && lr(e) <= 2147483647
            ? (xe(t, 125), Zl(t, e))
            : Sv(e)
              ? (xe(t, 124), wv(t, e))
              : (xe(t, 123), xv(t, e));
          break;
        case 'bigint':
          (xe(t, 122), kv(t, e));
          break;
        case 'object':
          if (e === null) xe(t, 126);
          else if (rn(e)) {
            (xe(t, 117), F(t, e.length));
            for (let n = 0; n < e.length; n++) En(t, e[n]);
          } else if (e instanceof Uint8Array) (xe(t, 116), Je(t, e));
          else {
            xe(t, 118);
            let n = Object.keys(e);
            F(t, n.length);
            for (let r = 0; r < n.length; r++) {
              let o = n[r];
              (dr(t, o), En(t, e[o]));
            }
          }
          break;
        case 'boolean':
          xe(t, e ? 120 : 121);
          break;
        default:
          xe(t, 127);
      }
    },
    bi = class extends cr {
      constructor(e) {
        (super(), (this.w = e), (this.s = null), (this.count = 0));
      }
      write(e) {
        this.s === e
          ? this.count++
          : (this.count > 0 && F(this, this.count - 1),
            (this.count = 1),
            this.w(this, e),
            (this.s = e));
      }
    };
  var x0 = (t) => {
      t.count > 0 &&
        (Zl(t.encoder, t.count === 1 ? t.s : -t.s), t.count > 1 && F(t.encoder, t.count - 2));
    },
    ur = class {
      constructor() {
        ((this.encoder = new cr()), (this.s = 0), (this.count = 0));
      }
      write(e) {
        this.s === e ? this.count++ : (x0(this), (this.count = 1), (this.s = e));
      }
      toUint8Array() {
        return (x0(this), pt(this.encoder));
      }
    };
  var k0 = (t) => {
      if (t.count > 0) {
        let e = t.diff * 2 + (t.count === 1 ? 0 : 1);
        (Zl(t.encoder, e), t.count > 1 && F(t.encoder, t.count - 2));
      }
    },
    Qr = class {
      constructor() {
        ((this.encoder = new cr()), (this.s = 0), (this.count = 0), (this.diff = 0));
      }
      write(e) {
        this.diff === e - this.s
          ? ((this.s = e), this.count++)
          : (k0(this), (this.count = 1), (this.diff = e - this.s), (this.s = e));
      }
      toUint8Array() {
        return (k0(this), pt(this.encoder));
      }
    },
    Xl = class {
      constructor() {
        ((this.sarr = []), (this.s = ''), (this.lensE = new ur()));
      }
      write(e) {
        ((this.s += e),
          this.s.length > 19 && (this.sarr.push(this.s), (this.s = '')),
          this.lensE.write(e.length));
      }
      toUint8Array() {
        let e = new cr();
        return (
          this.sarr.push(this.s),
          (this.s = ''),
          dr(e, this.sarr.join('')),
          wi(e, this.lensE.toUint8Array()),
          pt(e)
        );
      }
    };
  var nt = (t) => new Error(t),
    Fe = () => {
      throw nt('Method unimplemented');
    },
    me = () => {
      throw nt('Unexpected case');
    };
  var M0 = nt('Unexpected end of array'),
    T0 = nt('Integer out of Range'),
    eo = class {
      constructor(e) {
        ((this.arr = e), (this.pos = 0));
      }
    },
    mr = (t) => new eo(t),
    v0 = (t) => t.pos !== t.arr.length;
  var Cv = (t, e) => {
      let n = new Uint8Array(t.arr.buffer, t.pos + t.arr.byteOffset, e);
      return ((t.pos += e), n);
    },
    Ge = (t) => Cv(t, H(t));
  var fr = (t) => t.arr[t.pos++];
  var H = (t) => {
      let e = 0,
        n = 1,
        r = t.arr.length;
      for (; t.pos < r; ) {
        let o = t.arr[t.pos++];
        if (((e = e + (o & 127) * n), (n *= 128), o < 128)) return e;
        if (e > Yr) throw T0;
      }
      throw M0;
    },
    na = (t) => {
      let e = t.arr[t.pos++],
        n = e & 63,
        r = 64,
        o = (e & 64) > 0 ? -1 : 1;
      if ((e & 128) === 0) return o * n;
      let i = t.arr.length;
      for (; t.pos < i; ) {
        if (((e = t.arr[t.pos++]), (n = n + (e & 127) * r), (r *= 128), e < 128)) return o * n;
        if (n > Yr) throw T0;
      }
      throw M0;
    };
  var Mv = (t) => {
      let e = H(t);
      if (e === 0) return '';
      {
        let n = String.fromCodePoint(fr(t));
        if (--e < 100) for (; e--; ) n += String.fromCodePoint(fr(t));
        else
          for (; e > 0; ) {
            let r = e < 1e4 ? e : 1e4,
              o = t.arr.subarray(t.pos, t.pos + r);
            ((t.pos += r), (n += String.fromCodePoint.apply(null, o)), (e -= r));
          }
        return decodeURIComponent(escape(n));
      }
    },
    Tv = (t) => Jr.decode(Ge(t)),
    hr = Jr ? Tv : Mv;
  var Xu = (t, e) => {
      let n = new DataView(t.arr.buffer, t.arr.byteOffset + t.pos, e);
      return ((t.pos += e), n);
    },
    vv = (t) => Xu(t, 4).getFloat32(0, !1),
    Ev = (t) => Xu(t, 8).getFloat64(0, !1),
    Av = (t) => Xu(t, 8).getBigInt64(0, !1);
  var Nv = [
      (t) => {},
      (t) => null,
      na,
      vv,
      Ev,
      Av,
      (t) => !1,
      (t) => !0,
      hr,
      (t) => {
        let e = H(t),
          n = {};
        for (let r = 0; r < e; r++) {
          let o = hr(t);
          n[o] = to(t);
        }
        return n;
      },
      (t) => {
        let e = H(t),
          n = [];
        for (let r = 0; r < e; r++) n.push(to(t));
        return n;
      },
      Ge,
    ],
    to = (t) => Nv[127 - fr(t)](t),
    xi = class extends eo {
      constructor(e, n) {
        (super(e), (this.reader = n), (this.s = null), (this.count = 0));
      }
      read() {
        return (
          this.count === 0 &&
            ((this.s = this.reader(this)),
            v0(this) ? (this.count = H(this) + 1) : (this.count = -1)),
          this.count--,
          this.s
        );
      }
    };
  var pr = class extends eo {
    constructor(e) {
      (super(e), (this.s = 0), (this.count = 0));
    }
    read() {
      if (this.count === 0) {
        this.s = na(this);
        let e = Gl(this.s);
        ((this.count = 1), e && ((this.s = -this.s), (this.count = H(this) + 2)));
      }
      return (this.count--, this.s);
    }
  };
  var no = class extends eo {
      constructor(e) {
        (super(e), (this.s = 0), (this.count = 0), (this.diff = 0));
      }
      read() {
        if (this.count === 0) {
          let e = na(this),
            n = e & 1;
          ((this.diff = Te(e / 2)), (this.count = 1), n && (this.count = H(this) + 2));
        }
        return ((this.s += this.diff), this.count--, this.s);
      }
    },
    ta = class {
      constructor(e) {
        ((this.decoder = new pr(e)), (this.str = hr(this.decoder)), (this.spos = 0));
      }
      read() {
        let e = this.spos + this.decoder.read(),
          n = this.str.slice(this.spos, e);
        return ((this.spos = e), n);
      }
    };
  var YP = crypto.subtle,
    E0 = crypto.getRandomValues.bind(crypto);
  var Ov = Math.random,
    Qu = () => E0(new Uint32Array(1))[0];
  var A0 = (t) => t[Te(Ov() * t.length)],
    Dv = '10000000-1000-4000-8000' + -1e11,
    N0 = () => Dv.replace(/[018]/g, (t) => (t ^ (Qu() & (15 >> (t / 4)))).toString(16));
  var ra = Date.now;
  var Zu = (t) => new Promise(t);
  var XP = Promise.all.bind(Promise);
  var ef = (t) => (t === void 0 ? null : t);
  var tf = class {
      constructor() {
        this.map = new Map();
      }
      setItem(e, n) {
        this.map.set(e, n);
      }
      getItem(e) {
        return this.map.get(e);
      }
    },
    D0 = new tf(),
    Pv = !0;
  try {
    typeof localStorage < 'u' && localStorage && ((D0 = localStorage), (Pv = !1));
  } catch {}
  var R0 = D0;
  var gr = Symbol('Equality'),
    oa = (t, e) => t === e || t[gr]?.(e) || !1;
  var L0 = (t) => typeof t == 'object',
    P0 = Object.assign,
    rf = Object.keys;
  var _0 = (t, e) => {
    for (let n in t) e(t[n], n);
  };
  var ki = (t) => rf(t).length;
  var B0 = (t) => {
      for (let e in t) return !1;
      return !0;
    },
    Nn = (t, e) => {
      for (let n in t) if (!e(t[n], n)) return !1;
      return !0;
    },
    Si = (t, e) => Object.prototype.hasOwnProperty.call(t, e),
    of = (t, e) =>
      t === e || (ki(t) === ki(e) && Nn(t, (n, r) => (n !== void 0 || Si(e, r)) && oa(e[r], n))),
    Bv = Object.freeze,
    sf = (t) => {
      for (let e in t) {
        let n = t[e];
        (typeof n == 'object' || typeof n == 'function') && sf(t[e]);
      }
      return Bv(t);
    };
  var Mi = (t, e, n = 0) => {
    try {
      for (; n < t.length; n++) t[n](...e);
    } finally {
      n < t.length && Mi(t, e, n + 1);
    }
  };
  var $0 = (t) => t;
  var Ci = (t, e) => {
      if (t === e) return !0;
      if (
        t == null ||
        e == null ||
        (t.constructor !== e.constructor && (t.constructor || Object) !== (e.constructor || Object))
      )
        return !1;
      if (t[gr] != null) return t[gr](e);
      switch (t.constructor) {
        case ArrayBuffer:
          ((t = new Uint8Array(t)), (e = new Uint8Array(e)));
        case Uint8Array: {
          if (t.byteLength !== e.byteLength) return !1;
          for (let n = 0; n < t.length; n++) if (t[n] !== e[n]) return !1;
          break;
        }
        case Set: {
          if (t.size !== e.size) return !1;
          for (let n of t) if (!e.has(n)) return !1;
          break;
        }
        case Map: {
          if (t.size !== e.size) return !1;
          for (let n of t.keys()) if (!e.has(n) || !Ci(t.get(n), e.get(n))) return !1;
          break;
        }
        case void 0:
        case Object:
          if (ki(t) !== ki(e)) return !1;
          for (let n in t) if (!Si(t, n) || !Ci(t[n], e[n])) return !1;
          break;
        case Array:
          if (t.length !== e.length) return !1;
          for (let n = 0; n < t.length; n++) if (!Ci(t[n], e[n])) return !1;
          break;
        default:
          return !1;
      }
      return !0;
    },
    z0 = (t, e) => e.includes(t);
  var ro =
      typeof process < 'u' &&
      process.release &&
      /node|io\.js/.test(process.release.name) &&
      Object.prototype.toString.call(typeof process < 'u' ? process : 0) === '[object process]',
    vi = typeof window < 'u' && typeof document < 'u' && !ro,
    QP = typeof navigator < 'u' ? /Mac/.test(navigator.platform) : !1,
    Lt,
    $v = [],
    zv = () => {
      if (Lt === void 0)
        if (ro) {
          Lt = Pe();
          let t = process.argv,
            e = null;
          for (let n = 0; n < t.length; n++) {
            let r = t[n];
            r[0] === '-'
              ? (e !== null && Lt.set(e, ''), (e = r))
              : e !== null
                ? (Lt.set(e, r), (e = null))
                : $v.push(r);
          }
          e !== null && Lt.set(e, '');
        } else
          typeof location == 'object'
            ? ((Lt = Pe()),
              (location.search || '?')
                .slice(1)
                .split('&')
                .forEach((t) => {
                  if (t.length !== 0) {
                    let [e, n] = t.split('=');
                    (Lt.set(`--${Yu(e, '-')}`, n), Lt.set(`-${Yu(e, '-')}`, n));
                  }
                }))
            : (Lt = Pe());
      return Lt;
    },
    af = (t) => zv().has(t);
  var Ti = (t) => (ro ? ef(process.env[t.toUpperCase().replaceAll('-', '_')]) : ef(R0.getItem(t)));
  var U0 = (t) => af('--' + t) || Ti(t) !== null,
    H0 = U0('production'),
    Uv = ro && z0(process.env.FORCE_COLOR, ['true', '1', '2']),
    F0 =
      Uv ||
      (!af('--no-colors') &&
        !U0('no-color') &&
        (!ro || process.stdout.isTTY) &&
        (!ro || af('--color') || Ti('COLORTERM') !== null || (Ti('TERM') || '').includes('color')));
  var Hv = (t) => new Uint8Array(t);
  var Fv = (t) => {
      let e = '';
      for (let n = 0; n < t.byteLength; n++) e += gi(t[n]);
      return btoa(e);
    },
    Vv = (t) => Buffer.from(t.buffer, t.byteOffset, t.byteLength).toString('base64');
  var V0 = vi ? Fv : Vv;
  var W0 = (t) => {
      let e = Hv(t.byteLength);
      return (e.set(t), e);
    },
    j0 = (t) => S0((e) => En(e, t));
  var cf = class {
      constructor(e, n) {
        ((this.left = e), (this.right = n));
      }
    },
    Pt = (t, e) => new cf(t, e);
  var df = (t) => t.next() >= 0.5,
    sa = (t, e, n) => Te(t.next() * (n + 1 - e) + e);
  var uf = (t, e, n) => Te(t.next() * (n + 1 - e) + e);
  var ff = (t, e, n) => uf(t, e, n);
  var jv = (t) => gi(ff(t, 97, 122)),
    q0 = (t, e = 0, n = 20) => {
      let r = ff(t, e, n),
        o = '';
      for (let i = 0; i < r; i++) o += jv(t);
      return o;
    };
  var la = (t, e) => e[ff(t, 0, e.length - 1)];
  var qv = Symbol('0schema'),
    hf = class {
      constructor() {
        this._rerrs = [];
      }
      extend(e, n, r, o = null) {
        this._rerrs.push({ path: e, expected: n, has: r, message: o });
      }
      toString() {
        let e = [];
        for (let n = this._rerrs.length - 1; n > 0; n--) {
          let r = this._rerrs[n];
          e.push(
            y0(' ', (this._rerrs.length - n) * 2) +
              `${r.path != null ? `[${r.path}] ` : ''}${r.has} doesn't match ${r.expected}. ${r.message}`
          );
        }
        return e.join(`
`);
      }
    },
    pf = (t, e) =>
      t === e
        ? !0
        : t == null || e == null || t.constructor !== e.constructor
          ? !1
          : t[gr]
            ? oa(t, e)
            : rn(t)
              ? Jl(t, (n) => hi(e, (r) => pf(n, r)))
              : L0(t)
                ? Nn(t, (n, r) => pf(n, e[r]))
                : !1,
    ve = class {
      static _dilutes = !1;
      extends(e) {
        let [n, r] = [this.shape, e.shape];
        return (this.constructor._dilutes && ([r, n] = [n, r]), pf(n, r));
      }
      equals(e) {
        return this.constructor === e.constructor && Ci(this.shape, e.shape);
      }
      [qv]() {
        return !0;
      }
      [gr](e) {
        return this.equals(e);
      }
      validate(e) {
        return this.check(e);
      }
      check(e, n) {
        Fe();
      }
      get nullable() {
        return ao(this, wa);
      }
      get optional() {
        return new aa(this);
      }
      cast(e) {
        return (Y0(e, this), e);
      }
      expect(e) {
        return (Y0(e, this), e);
      }
    },
    Ai = class extends ve {
      constructor(e, n) {
        (super(), (this.shape = e), (this._c = n));
      }
      check(e, n = void 0) {
        let r = e?.constructor === this.shape && (this._c == null || this._c(e));
        return (
          !r &&
            n?.extend(
              null,
              this.shape.name,
              e?.constructor.name,
              e?.constructor !== this.shape ? 'Constructor match failed' : 'Check failed'
            ),
          r
        );
      }
    },
    de = (t, e = null) => new Ai(t, e),
    e_ = de(Ai),
    Ni = class extends ve {
      constructor(e) {
        (super(), (this.shape = e));
      }
      check(e, n) {
        let r = this.shape(e);
        return (
          !r && n?.extend(null, 'custom prop', e?.constructor.name, 'failed to check custom prop'),
          r
        );
      }
    },
    ge = (t) => new Ni(t),
    t_ = de(Ni),
    so = class extends ve {
      constructor(e) {
        (super(), (this.shape = e));
      }
      check(e, n) {
        let r = this.shape.some((o) => o === e);
        return (!r && n?.extend(null, this.shape.join(' | '), e.toString()), r);
      }
    },
    ya = (...t) => new so(t),
    J0 = de(so),
    Yv = RegExp.escape || ((t) => t.replace(/[().|&,$^[\]]/g, (e) => '\\' + e)),
    G0 = (t) => {
      if (lo.check(t)) return [Yv(t)];
      if (J0.check(t)) return t.shape.map((e) => e + '');
      if (tb.check(t)) return ['[+-]?\\d+.?\\d*'];
      if (nb.check(t)) return ['.*'];
      if (ma.check(t)) return t.shape.map(G0).flat(1);
      me();
    },
    mf = class extends ve {
      constructor(e) {
        (super(),
          (this.shape = e),
          (this._r = new RegExp(
            '^' +
              e
                .map(G0)
                .map((n) => `(${n.join('|')})`)
                .join('') +
              '$'
          )));
      }
      check(e, n) {
        let r = this._r.exec(e) != null;
        return (
          !r &&
            n?.extend(
              null,
              this._r.toString(),
              e.toString(),
              "String doesn't match string template."
            ),
          r
        );
      }
    };
  var n_ = de(mf),
    Jv = Symbol('optional'),
    aa = class extends ve {
      constructor(e) {
        (super(), (this.shape = e));
      }
      check(e, n) {
        let r = e === void 0 || this.shape.check(e);
        return (!r && n?.extend(null, 'undefined (optional)', '()'), r);
      }
      get [Jv]() {
        return !0;
      }
    },
    Gv = de(aa),
    ca = class extends ve {
      check(e, n) {
        return (n?.extend(null, 'never', typeof e), !1);
      }
    },
    r_ = new ca(),
    o_ = de(ca),
    da = class t extends ve {
      constructor(e, n = !1) {
        (super(), (this.shape = e), (this._isPartial = n));
      }
      static _dilutes = !0;
      get partial() {
        return new t(this.shape, !0);
      }
      check(e, n) {
        return e == null
          ? (n?.extend(null, 'object', 'null'), !1)
          : Nn(this.shape, (r, o) => {
              let i = (this._isPartial && !Si(e, o)) || r.check(e[o], n);
              return (
                !i &&
                  n?.extend(
                    o.toString(),
                    r.toString(),
                    typeof e[o],
                    'Object property does not match'
                  ),
                i
              );
            });
      }
    },
    Xv = (t) => new da(t),
    Qv = de(da),
    Zv = ge((t) => t != null && (t.constructor === Object || t.constructor == null)),
    ua = class extends ve {
      constructor(e, n) {
        (super(), (this.shape = { keys: e, values: n }));
      }
      check(e, n) {
        return (
          e != null &&
          Nn(e, (r, o) => {
            let i = this.shape.keys.check(o, n);
            return (
              !i &&
                n?.extend(
                  o + '',
                  'Record',
                  typeof e,
                  i ? "Key doesn't match schema" : "Value doesn't match value"
                ),
              i && this.shape.values.check(r, n)
            );
          })
        );
      }
    },
    X0 = (t, e) => new ua(t, e),
    eE = de(ua),
    fa = class extends ve {
      constructor(e) {
        (super(), (this.shape = e));
      }
      check(e, n) {
        return (
          e != null &&
          Nn(this.shape, (r, o) => {
            let i = r.check(e[o], n);
            return (!i && n?.extend(o.toString(), 'Tuple', typeof r), i);
          })
        );
      }
    },
    tE = (...t) => new fa(t),
    i_ = de(fa),
    ha = class extends ve {
      constructor(e) {
        (super(), (this.shape = e.length === 1 ? e[0] : new Ii(e)));
      }
      check(e, n) {
        let r = rn(e) && Jl(e, (o) => this.shape.check(o));
        return (!r && n?.extend(null, 'Array', ''), r);
      }
    },
    Q0 = (...t) => new ha(t),
    nE = de(ha),
    rE = ge((t) => rn(t)),
    pa = class extends ve {
      constructor(e, n) {
        (super(), (this.shape = e), (this._c = n));
      }
      check(e, n) {
        let r = e instanceof this.shape && (this._c == null || this._c(e));
        return (!r && n?.extend(null, this.shape.name, e?.constructor.name), r);
      }
    },
    oE = (t, e = null) => new pa(t, e),
    s_ = de(pa),
    iE = oE(ve),
    gf = class extends ve {
      constructor(e) {
        (super(),
          (this.len = e.length - 1),
          (this.args = tE(...e.slice(-1))),
          (this.res = e[this.len]));
      }
      check(e, n) {
        let r = e.constructor === Function && e.length <= this.len;
        return (!r && n?.extend(null, 'function', typeof e), r);
      }
    };
  var sE = de(gf),
    lE = ge((t) => typeof t == 'function'),
    yf = class extends ve {
      constructor(e) {
        (super(), (this.shape = e));
      }
      check(e, n) {
        let r = Jl(this.shape, (o) => o.check(e, n));
        return (!r && n?.extend(null, 'Intersectinon', typeof e), r);
      }
    };
  var l_ = de(yf, (t) => t.shape.length > 0),
    Ii = class extends ve {
      static _dilutes = !0;
      constructor(e) {
        (super(), (this.shape = e));
      }
      check(e, n) {
        let r = hi(this.shape, (o) => o.check(e, n));
        return (n?.extend(null, 'Union', typeof e), r);
      }
    },
    ao = (...t) =>
      t.findIndex((e) => ma.check(e)) >= 0
        ? ao(
            ...t
              .map((e) => Oi(e))
              .map((e) => (ma.check(e) ? e.shape : [e]))
              .flat(1)
          )
        : t.length === 1
          ? t[0]
          : new Ii(t),
    ma = de(Ii),
    Z0 = () => !0,
    ga = ge(Z0),
    aE = de(Ni, (t) => t.shape === Z0),
    wf = ge((t) => typeof t == 'bigint'),
    cE = ge((t) => t === wf),
    eb = ge((t) => typeof t == 'symbol'),
    a_ = ge((t) => t === eb),
    io = ge((t) => typeof t == 'number'),
    tb = ge((t) => t === io),
    lo = ge((t) => typeof t == 'string'),
    nb = ge((t) => t === lo),
    ba = ge((t) => typeof t == 'boolean'),
    dE = ge((t) => t === ba),
    rb = ya(void 0),
    c_ = de(so, (t) => t.shape.length === 1 && t.shape[0] === void 0),
    d_ = ya(void 0);
  var wa = ya(null),
    uE = de(so, (t) => t.shape.length === 1 && t.shape[0] === null),
    u_ = de(Uint8Array),
    f_ = de(Ai, (t) => t.shape === Uint8Array),
    fE = ao(io, lo, wa, rb, wf, ba, eb),
    h_ = (() => {
      let t = Q0(ga),
        e = X0(lo, ga),
        n = ao(io, lo, wa, ba, t, e);
      return ((t.shape = n), (e.shape.values = n), n);
    })(),
    Oi = (t) => {
      if (iE.check(t)) return t;
      if (Zv.check(t)) {
        let e = {};
        for (let n in t) e[n] = Oi(t[n]);
        return Xv(e);
      } else {
        if (rE.check(t)) return ao(...t.map(Oi));
        if (fE.check(t)) return ya(t);
        if (lE.check(t)) return de(t);
      }
      me();
    },
    Y0 = H0
      ? () => {}
      : (t, e) => {
          let n = new hf();
          if (!e.check(t, n))
            throw nt(`Expected value to be of type ${e.constructor.name}.
${n.toString()}`);
        },
    bf = class {
      constructor(e) {
        ((this.patterns = []), (this.$state = e));
      }
      if(e, n) {
        return (this.patterns.push({ if: Oi(e), h: n }), this);
      }
      else(e) {
        return this.if(ga, e);
      }
      done() {
        return (e, n) => {
          for (let r = 0; r < this.patterns.length; r++) {
            let o = this.patterns[r];
            if (o.if.check(e)) return o.h(e, n);
          }
          throw nt('Unhandled pattern');
        };
      }
    },
    hE = (t) => new bf(t),
    ob = hE(ga)
      .if(tb, (t, e) => sa(e, Ku, Yr))
      .if(nb, (t, e) => q0(e))
      .if(dE, (t, e) => df(e))
      .if(cE, (t, e) => BigInt(sa(e, Ku, Yr)))
      .if(ma, (t, e) => oo(e, la(e, t.shape)))
      .if(Qv, (t, e) => {
        let n = {};
        for (let r in t.shape) {
          let o = t.shape[r];
          if (Gv.check(o)) {
            if (df(e)) continue;
            o = o.shape;
          }
          n[r] = ob(o, e);
        }
        return n;
      })
      .if(nE, (t, e) => {
        let n = [],
          r = uf(e, 0, 42);
        for (let o = 0; o < r; o++) n.push(oo(e, t.shape));
        return n;
      })
      .if(J0, (t, e) => la(e, t.shape))
      .if(uE, (t, e) => null)
      .if(sE, (t, e) => {
        let n = oo(e, t.res);
        return () => n;
      })
      .if(aE, (t, e) => oo(e, la(e, [io, lo, wa, rb, wf, ba, Q0(io), X0(ao('a', 'b', 'c'), io)])))
      .if(eE, (t, e) => {
        let n = {},
          r = sa(e, 0, 3);
        for (let o = 0; o < r; o++) {
          let i = oo(e, t.shape.keys),
            s = oo(e, t.shape.values);
          n[i] = s;
        }
        return n;
      })
      .done(),
    oo = (t, e) => ob(Oi(e), t);
  var sn = typeof document < 'u' ? document : {};
  var p_ = ge((t) => t.nodeType === bE);
  var m_ = typeof DOMParser < 'u' ? new DOMParser() : null;
  var g_ = ge((t) => t.nodeType === mE);
  var y_ = ge((t) => t.nodeType === gE);
  var ib = (t) => u0(t, (e, n) => `${n}:${e};`).join('');
  var mE = sn.ELEMENT_NODE,
    gE = sn.TEXT_NODE,
    b_ = sn.CDATA_SECTION_NODE,
    w_ = sn.COMMENT_NODE,
    yE = sn.DOCUMENT_NODE,
    x_ = sn.DOCUMENT_TYPE_NODE,
    bE = sn.DOCUMENT_FRAGMENT_NODE,
    k_ = ge((t) => t.nodeType === yE);
  var xa = (t) =>
      class {
        constructor(n) {
          this._ = n;
        }
        destroy() {
          t(this._);
        }
      },
    wE = xa(clearTimeout),
    xf = (t, e) => new wE(setTimeout(e, t)),
    C_ = xa(clearInterval);
  var M_ = xa((t) => typeof requestAnimationFrame < 'u' && cancelAnimationFrame(t));
  var T_ = xa((t) => typeof cancelIdleCallback < 'u' && cancelIdleCallback(t));
  var _t = Symbol;
  var Di = _t(),
    Ri = _t(),
    kf = _t(),
    Sf = _t(),
    Cf = _t(),
    Li = _t(),
    Mf = _t(),
    co = _t(),
    Tf = _t(),
    lb = (t) => {
      t.length === 1 && t[0]?.constructor === Function && (t = t[0]());
      let e = [],
        n = [],
        r = 0;
      for (; r < t.length; r++) {
        let o = t[r];
        if (o === void 0) break;
        if (o.constructor === String || o.constructor === Number) e.push(o);
        else if (o.constructor === Object) break;
      }
      for (r > 0 && n.push(e.join('')); r < t.length; r++) {
        let o = t[r];
        o instanceof Symbol || n.push(o);
      }
      return n;
    };
  var v_ = ra();
  var CE = {
      [Di]: Pt('font-weight', 'bold'),
      [Ri]: Pt('font-weight', 'normal'),
      [kf]: Pt('color', 'blue'),
      [Cf]: Pt('color', 'green'),
      [Sf]: Pt('color', 'grey'),
      [Li]: Pt('color', 'red'),
      [Mf]: Pt('color', 'purple'),
      [co]: Pt('color', 'orange'),
      [Tf]: Pt('color', 'black'),
    },
    ME = (t) => {
      t.length === 1 && t[0]?.constructor === Function && (t = t[0]());
      let e = [],
        n = [],
        r = Pe(),
        o = [],
        i = 0;
      for (; i < t.length; i++) {
        let s = t[i],
          l = CE[s];
        if (l !== void 0) r.set(l.left, l.right);
        else {
          if (s === void 0) break;
          if (s.constructor === String || s.constructor === Number) {
            let a = ib(r);
            i > 0 || a.length > 0 ? (e.push('%c' + s), n.push(a)) : e.push(s);
          } else break;
        }
      }
      for (i > 0 && ((o = n), o.unshift(e.join(''))); i < t.length; i++) {
        let s = t[i];
        s instanceof Symbol || o.push(s);
      }
      return o;
    },
    ab = F0 ? ME : lb,
    cb = (...t) => {
      (console.log(...ab(t)), db.forEach((e) => e.print(t)));
    },
    vf = (...t) => {
      (console.warn(...ab(t)), t.unshift(co), db.forEach((e) => e.print(t)));
    };
  var db = wt();
  var ub = (t) => ({
      [Symbol.iterator]() {
        return this;
      },
      next: t,
    }),
    fb = (t, e) =>
      ub(() => {
        let n;
        do n = t.next();
        while (!n.done && !e(n.value));
        return n;
      }),
    ka = (t, e) =>
      ub(() => {
        let { done: n, value: r } = t.next();
        return { done: n, value: n ? void 0 : e(r) };
      });
  var _i = class {
      constructor(e, n) {
        ((this.clock = e), (this.len = n));
      }
    },
    Rn = class {
      constructor() {
        this.clients = new Map();
      }
    },
    ln = (t, e, n) =>
      e.clients.forEach((r, o) => {
        let i = t.doc.store.clients.get(o);
        if (i != null) {
          let s = i[i.length - 1],
            l = s.id.clock + s.length;
          for (let a = 0, c = r[a]; a < r.length && c.clock < l; c = r[++a])
            _b(t, i, c.clock, c.len, n);
        }
      }),
    NE = (t, e) => {
      let n = 0,
        r = t.length - 1;
      for (; n <= r; ) {
        let o = Te((n + r) / 2),
          i = t[o],
          s = i.clock;
        if (s <= e) {
          if (e < s + i.len) return o;
          n = o + 1;
        } else r = o - 1;
      }
      return null;
    },
    Sr = (t, e) => {
      let n = t.clients.get(e.client);
      return n !== void 0 && NE(n, e.clock) !== null;
    },
    jf = (t) => {
      t.clients.forEach((e) => {
        e.sort((o, i) => o.clock - i.clock);
        let n, r;
        for (n = 1, r = 1; n < e.length; n++) {
          let o = e[r - 1],
            i = e[n];
          o.clock + o.len >= i.clock
            ? (o.len = ht(o.len, i.clock + i.len - o.clock))
            : (r < n && (e[r] = i), r++);
        }
        e.length = r;
      });
    },
    Af = (t) => {
      let e = new Rn();
      for (let n = 0; n < t.length; n++)
        t[n].clients.forEach((r, o) => {
          if (!e.clients.has(o)) {
            let i = r.slice();
            for (let s = n + 1; s < t.length; s++) h0(i, t[s].clients.get(o) || []);
            e.clients.set(o, i);
          }
        });
      return (jf(e), e);
    },
    Bi = (t, e, n, r) => {
      ft(t.clients, e, () => []).push(new _i(n, r));
    },
    za = () => new Rn(),
    Nb = (t) => {
      let e = za();
      return (
        t.clients.forEach((n, r) => {
          let o = [];
          for (let i = 0; i < n.length; i++) {
            let s = n[i];
            if (s.deleted) {
              let l = s.id.clock,
                a = s.length;
              if (i + 1 < n.length)
                for (let c = n[i + 1]; i + 1 < n.length && c.deleted; c = n[++i + 1]) a += c.length;
              o.push(new _i(l, a));
            }
          }
          o.length > 0 && e.clients.set(r, o);
        }),
        e
      );
    },
    yo = (t, e) => {
      (F(t.restEncoder, e.clients.size),
        Rt(e.clients.entries())
          .sort((n, r) => r[0] - n[0])
          .forEach(([n, r]) => {
            (t.resetDsCurVal(), F(t.restEncoder, n));
            let o = r.length;
            F(t.restEncoder, o);
            for (let i = 0; i < o; i++) {
              let s = r[i];
              (t.writeDsClock(s.clock), t.writeDsLen(s.len));
            }
          }));
    },
    Kf = (t) => {
      let e = new Rn(),
        n = H(t.restDecoder);
      for (let r = 0; r < n; r++) {
        t.resetDsCurVal();
        let o = H(t.restDecoder),
          i = H(t.restDecoder);
        if (i > 0) {
          let s = ft(e.clients, o, () => []);
          for (let l = 0; l < i; l++) s.push(new _i(t.readDsClock(), t.readDsLen()));
        }
      }
      return e;
    },
    mb = (t, e, n) => {
      let r = new Rn(),
        o = H(t.restDecoder);
      for (let i = 0; i < o; i++) {
        t.resetDsCurVal();
        let s = H(t.restDecoder),
          l = H(t.restDecoder),
          a = n.clients.get(s) || [],
          c = se(n, s);
        for (let d = 0; d < l; d++) {
          let u = t.readDsClock(),
            f = u + t.readDsLen();
          if (u < c) {
            c < f && Bi(r, s, c, f - c);
            let h = mt(a, u),
              p = a[h];
            for (
              !p.deleted && p.id.clock < u && (a.splice(h + 1, 0, $a(e, p, u - p.id.clock)), h++);
              h < a.length && ((p = a[h++]), p.id.clock < f);
            )
              p.deleted ||
                (f < p.id.clock + p.length && a.splice(h, 0, $a(e, p, f - p.id.clock)),
                p.delete(e));
          } else Bi(r, s, u, f - u);
        }
      }
      if (r.clients.size > 0) {
        let i = new an();
        return (F(i.restEncoder, 0), yo(i, r), i.toUint8Array());
      }
      return null;
    };
  var Ib = Qu,
    Bt = class t extends mi {
      constructor({
        guid: e = N0(),
        collectionid: n = null,
        gc: r = !0,
        gcFilter: o = () => !0,
        meta: i = null,
        autoLoad: s = !1,
        shouldLoad: l = !0,
      } = {}) {
        (super(),
          (this.gc = r),
          (this.gcFilter = o),
          (this.clientID = Ib()),
          (this.guid = e),
          (this.collectionid = n),
          (this.share = new Map()),
          (this.store = new Da()),
          (this._transaction = null),
          (this._transactionCleanups = []),
          (this.subdocs = new Set()),
          (this._item = null),
          (this.shouldLoad = l),
          (this.autoLoad = s),
          (this.meta = i),
          (this.isLoaded = !1),
          (this.isSynced = !1),
          (this.isDestroyed = !1),
          (this.whenLoaded = Zu((c) => {
            this.on('load', () => {
              ((this.isLoaded = !0), c(this));
            });
          })));
        let a = () =>
          Zu((c) => {
            let d = (u) => {
              (u === void 0 || u === !0) && (this.off('sync', d), c());
            };
            this.on('sync', d);
          });
        (this.on('sync', (c) => {
          (c === !1 && this.isSynced && (this.whenSynced = a()),
            (this.isSynced = c === void 0 || c === !0),
            this.isSynced && !this.isLoaded && this.emit('load', [this]));
        }),
          (this.whenSynced = a()));
      }
      load() {
        let e = this._item;
        (e !== null &&
          !this.shouldLoad &&
          X(
            e.parent.doc,
            (n) => {
              n.subdocsLoaded.add(this);
            },
            null,
            !0
          ),
          (this.shouldLoad = !0));
      }
      getSubdocs() {
        return this.subdocs;
      }
      getSubdocGuids() {
        return new Set(Rt(this.subdocs).map((e) => e.guid));
      }
      transact(e, n = null) {
        return X(this, e, n);
      }
      get(e, n = ue) {
        let r = ft(this.share, e, () => {
            let i = new n();
            return (i._integrate(this, null), i);
          }),
          o = r.constructor;
        if (n !== ue && o !== n)
          if (o === ue) {
            let i = new n();
            ((i._map = r._map),
              r._map.forEach((s) => {
                for (; s !== null; s = s.left) s.parent = i;
              }),
              (i._start = r._start));
            for (let s = i._start; s !== null; s = s.right) s.parent = i;
            return ((i._length = r._length), this.share.set(e, i), i._integrate(this, null), i);
          } else
            throw new Error(
              `Type with the name ${e} has already been defined with a different constructor`
            );
        return r;
      }
      getArray(e = '') {
        return this.get(e, _a);
      }
      getText(e = '') {
        return this.get(e, cn);
      }
      getMap(e = '') {
        return this.get(e, Fi);
      }
      getXmlElement(e = '') {
        return this.get(e, fe);
      }
      getXmlFragment(e = '') {
        return this.get(e, xr);
      }
      toJSON() {
        let e = {};
        return (
          this.share.forEach((n, r) => {
            e[r] = n.toJSON();
          }),
          e
        );
      }
      destroy() {
        ((this.isDestroyed = !0), Rt(this.subdocs).forEach((n) => n.destroy()));
        let e = this._item;
        if (e !== null) {
          this._item = null;
          let n = e.content;
          ((n.doc = new t({ guid: this.guid, ...n.opts, shouldLoad: !1 })),
            (n.doc._item = e),
            X(
              e.parent.doc,
              (r) => {
                let o = n.doc;
                (e.deleted || r.subdocsAdded.add(o), r.subdocsRemoved.add(this));
              },
              null,
              !0
            ));
        }
        (this.emit('destroyed', [!0]), this.emit('destroy', [this]), super.destroy());
      }
    },
    Aa = class {
      constructor(e) {
        this.restDecoder = e;
      }
      resetDsCurVal() {}
      readDsClock() {
        return H(this.restDecoder);
      }
      readDsLen() {
        return H(this.restDecoder);
      }
    },
    Na = class extends Aa {
      readLeftID() {
        return $(H(this.restDecoder), H(this.restDecoder));
      }
      readRightID() {
        return $(H(this.restDecoder), H(this.restDecoder));
      }
      readClient() {
        return H(this.restDecoder);
      }
      readInfo() {
        return fr(this.restDecoder);
      }
      readString() {
        return hr(this.restDecoder);
      }
      readParentInfo() {
        return H(this.restDecoder) === 1;
      }
      readTypeRef() {
        return H(this.restDecoder);
      }
      readLen() {
        return H(this.restDecoder);
      }
      readAny() {
        return to(this.restDecoder);
      }
      readBuf() {
        return W0(Ge(this.restDecoder));
      }
      readJSON() {
        return JSON.parse(hr(this.restDecoder));
      }
      readKey() {
        return hr(this.restDecoder);
      }
    },
    Nf = class {
      constructor(e) {
        ((this.dsCurrVal = 0), (this.restDecoder = e));
      }
      resetDsCurVal() {
        this.dsCurrVal = 0;
      }
      readDsClock() {
        return ((this.dsCurrVal += H(this.restDecoder)), this.dsCurrVal);
      }
      readDsLen() {
        let e = H(this.restDecoder) + 1;
        return ((this.dsCurrVal += e), e);
      }
    },
    Ln = class extends Nf {
      constructor(e) {
        (super(e),
          (this.keys = []),
          H(e),
          (this.keyClockDecoder = new no(Ge(e))),
          (this.clientDecoder = new pr(Ge(e))),
          (this.leftClockDecoder = new no(Ge(e))),
          (this.rightClockDecoder = new no(Ge(e))),
          (this.infoDecoder = new xi(Ge(e), fr)),
          (this.stringDecoder = new ta(Ge(e))),
          (this.parentInfoDecoder = new xi(Ge(e), fr)),
          (this.typeRefDecoder = new pr(Ge(e))),
          (this.lenDecoder = new pr(Ge(e))));
      }
      readLeftID() {
        return new Dn(this.clientDecoder.read(), this.leftClockDecoder.read());
      }
      readRightID() {
        return new Dn(this.clientDecoder.read(), this.rightClockDecoder.read());
      }
      readClient() {
        return this.clientDecoder.read();
      }
      readInfo() {
        return this.infoDecoder.read();
      }
      readString() {
        return this.stringDecoder.read();
      }
      readParentInfo() {
        return this.parentInfoDecoder.read() === 1;
      }
      readTypeRef() {
        return this.typeRefDecoder.read();
      }
      readLen() {
        return this.lenDecoder.read();
      }
      readAny() {
        return to(this.restDecoder);
      }
      readBuf() {
        return Ge(this.restDecoder);
      }
      readJSON() {
        return to(this.restDecoder);
      }
      readKey() {
        let e = this.keyClockDecoder.read();
        if (e < this.keys.length) return this.keys[e];
        {
          let n = this.stringDecoder.read();
          return (this.keys.push(n), n);
        }
      }
    },
    Ia = class {
      constructor() {
        this.restEncoder = Zr();
      }
      toUint8Array() {
        return pt(this.restEncoder);
      }
      resetDsCurVal() {}
      writeDsClock(e) {
        F(this.restEncoder, e);
      }
      writeDsLen(e) {
        F(this.restEncoder, e);
      }
    },
    br = class extends Ia {
      writeLeftID(e) {
        (F(this.restEncoder, e.client), F(this.restEncoder, e.clock));
      }
      writeRightID(e) {
        (F(this.restEncoder, e.client), F(this.restEncoder, e.clock));
      }
      writeClient(e) {
        F(this.restEncoder, e);
      }
      writeInfo(e) {
        Ql(this.restEncoder, e);
      }
      writeString(e) {
        dr(this.restEncoder, e);
      }
      writeParentInfo(e) {
        F(this.restEncoder, e ? 1 : 0);
      }
      writeTypeRef(e) {
        F(this.restEncoder, e);
      }
      writeLen(e) {
        F(this.restEncoder, e);
      }
      writeAny(e) {
        En(this.restEncoder, e);
      }
      writeBuf(e) {
        Je(this.restEncoder, e);
      }
      writeJSON(e) {
        dr(this.restEncoder, JSON.stringify(e));
      }
      writeKey(e) {
        dr(this.restEncoder, e);
      }
    },
    Oa = class {
      constructor() {
        ((this.restEncoder = Zr()), (this.dsCurrVal = 0));
      }
      toUint8Array() {
        return pt(this.restEncoder);
      }
      resetDsCurVal() {
        this.dsCurrVal = 0;
      }
      writeDsClock(e) {
        let n = e - this.dsCurrVal;
        ((this.dsCurrVal = e), F(this.restEncoder, n));
      }
      writeDsLen(e) {
        (e === 0 && me(), F(this.restEncoder, e - 1), (this.dsCurrVal += e));
      }
    },
    an = class extends Oa {
      constructor() {
        (super(),
          (this.keyMap = new Map()),
          (this.keyClock = 0),
          (this.keyClockEncoder = new Qr()),
          (this.clientEncoder = new ur()),
          (this.leftClockEncoder = new Qr()),
          (this.rightClockEncoder = new Qr()),
          (this.infoEncoder = new bi(Ql)),
          (this.stringEncoder = new Xl()),
          (this.parentInfoEncoder = new bi(Ql)),
          (this.typeRefEncoder = new ur()),
          (this.lenEncoder = new ur()));
      }
      toUint8Array() {
        let e = Zr();
        return (
          F(e, 0),
          Je(e, this.keyClockEncoder.toUint8Array()),
          Je(e, this.clientEncoder.toUint8Array()),
          Je(e, this.leftClockEncoder.toUint8Array()),
          Je(e, this.rightClockEncoder.toUint8Array()),
          Je(e, pt(this.infoEncoder)),
          Je(e, this.stringEncoder.toUint8Array()),
          Je(e, pt(this.parentInfoEncoder)),
          Je(e, this.typeRefEncoder.toUint8Array()),
          Je(e, this.lenEncoder.toUint8Array()),
          wi(e, pt(this.restEncoder)),
          pt(e)
        );
      }
      writeLeftID(e) {
        (this.clientEncoder.write(e.client), this.leftClockEncoder.write(e.clock));
      }
      writeRightID(e) {
        (this.clientEncoder.write(e.client), this.rightClockEncoder.write(e.clock));
      }
      writeClient(e) {
        this.clientEncoder.write(e);
      }
      writeInfo(e) {
        this.infoEncoder.write(e);
      }
      writeString(e) {
        this.stringEncoder.write(e);
      }
      writeParentInfo(e) {
        this.parentInfoEncoder.write(e ? 1 : 0);
      }
      writeTypeRef(e) {
        this.typeRefEncoder.write(e);
      }
      writeLen(e) {
        this.lenEncoder.write(e);
      }
      writeAny(e) {
        En(this.restEncoder, e);
      }
      writeBuf(e) {
        Je(this.restEncoder, e);
      }
      writeJSON(e) {
        En(this.restEncoder, e);
      }
      writeKey(e) {
        let n = this.keyMap.get(e);
        n === void 0
          ? (this.keyClockEncoder.write(this.keyClock++), this.stringEncoder.write(e))
          : this.keyClockEncoder.write(n);
      }
    },
    IE = (t, e, n, r) => {
      r = ht(r, e[0].id.clock);
      let o = mt(e, r);
      (F(t.restEncoder, e.length - o), t.writeClient(n), F(t.restEncoder, r));
      let i = e[o];
      i.write(t, r - i.id.clock);
      for (let s = o + 1; s < e.length; s++) e[s].write(t, 0);
    },
    qf = (t, e, n) => {
      let r = new Map();
      (n.forEach((o, i) => {
        se(e, i) > o && r.set(i, o);
      }),
        Yi(e).forEach((o, i) => {
          n.has(i) || r.set(i, 0);
        }),
        F(t.restEncoder, r.size),
        Rt(r.entries())
          .sort((o, i) => i[0] - o[0])
          .forEach(([o, i]) => {
            IE(t, e.clients.get(o), o, i);
          }));
    },
    OE = (t, e) => {
      let n = Pe(),
        r = H(t.restDecoder);
      for (let o = 0; o < r; o++) {
        let i = H(t.restDecoder),
          s = new Array(i),
          l = t.readClient(),
          a = H(t.restDecoder);
        n.set(l, { i: 0, refs: s });
        for (let c = 0; c < i; c++) {
          let d = t.readInfo();
          switch (31 & d) {
            case 0: {
              let u = t.readLen();
              ((s[c] = new Qe($(l, a), u)), (a += u));
              break;
            }
            case 10: {
              let u = H(t.restDecoder);
              ((s[c] = new Ze($(l, a), u)), (a += u));
              break;
            }
            default: {
              let u = (d & 192) === 0,
                f = new G(
                  $(l, a),
                  null,
                  (d & 128) === 128 ? t.readLeftID() : null,
                  null,
                  (d & 64) === 64 ? t.readRightID() : null,
                  u ? (t.readParentInfo() ? e.get(t.readString()) : t.readLeftID()) : null,
                  u && (d & 32) === 32 ? t.readString() : null,
                  nw(t, d)
                );
              ((s[c] = f), (a += f.length));
            }
          }
        }
      }
      return n;
    },
    DE = (t, e, n) => {
      let r = [],
        o = Rt(n.keys()).sort((h, p) => h - p);
      if (o.length === 0) return null;
      let i = () => {
          if (o.length === 0) return null;
          let h = n.get(o[o.length - 1]);
          for (; h.refs.length === h.i; )
            if ((o.pop(), o.length > 0)) h = n.get(o[o.length - 1]);
            else return null;
          return h;
        },
        s = i();
      if (s === null) return null;
      let l = new Da(),
        a = new Map(),
        c = (h, p) => {
          let m = a.get(h);
          (m == null || m > p) && a.set(h, p);
        },
        d = s.refs[s.i++],
        u = new Map(),
        f = () => {
          for (let h of r) {
            let p = h.id.client,
              m = n.get(p);
            (m
              ? (m.i--, l.clients.set(p, m.refs.slice(m.i)), n.delete(p), (m.i = 0), (m.refs = []))
              : l.clients.set(p, [h]),
              (o = o.filter((g) => g !== p)));
          }
          r.length = 0;
        };
      for (;;) {
        if (d.constructor !== Ze) {
          let p = ft(u, d.id.client, () => se(e, d.id.client)) - d.id.clock;
          if (p < 0) (r.push(d), c(d.id.client, d.id.clock - 1), f());
          else {
            let m = d.getMissing(t, e);
            if (m !== null) {
              r.push(d);
              let g = n.get(m) || { refs: [], i: 0 };
              if (g.refs.length === g.i) (c(m, se(e, m)), f());
              else {
                d = g.refs[g.i++];
                continue;
              }
            } else
              (p === 0 || p < d.length) &&
                (d.integrate(t, p), u.set(d.id.client, d.id.clock + d.length));
          }
        }
        if (r.length > 0) d = r.pop();
        else if (s !== null && s.i < s.refs.length) d = s.refs[s.i++];
        else {
          if (((s = i()), s === null)) break;
          d = s.refs[s.i++];
        }
      }
      if (l.clients.size > 0) {
        let h = new an();
        return (qf(h, l, new Map()), F(h.restEncoder, 0), { missing: a, update: h.toUint8Array() });
      }
      return null;
    },
    RE = (t, e) => qf(t, e.doc.store, e.beforeState),
    LE = (t, e, n, r = new Ln(t)) =>
      X(
        e,
        (o) => {
          o.local = !1;
          let i = !1,
            s = o.doc,
            l = s.store,
            a = OE(r, s),
            c = DE(o, l, a),
            d = l.pendingStructs;
          if (d) {
            for (let [f, h] of d.missing)
              if (h < se(l, f)) {
                i = !0;
                break;
              }
            if (c) {
              for (let [f, h] of c.missing) {
                let p = d.missing.get(f);
                (p == null || p > h) && d.missing.set(f, h);
              }
              d.update = Ra([d.update, c.update]);
            }
          } else l.pendingStructs = c;
          let u = mb(r, o, l);
          if (l.pendingDs) {
            let f = new Ln(mr(l.pendingDs));
            H(f.restDecoder);
            let h = mb(f, o, l);
            u && h ? (l.pendingDs = Ra([u, h])) : (l.pendingDs = u || h);
          } else l.pendingDs = u;
          if (i) {
            let f = l.pendingStructs.update;
            ((l.pendingStructs = null), qi(o.doc, f));
          }
        },
        n,
        !1
      );
  var qi = (t, e, n, r = Ln) => {
      let o = mr(e);
      LE(o, t, n, new r(o));
    },
    Yf = (t, e, n) => qi(t, e, n, Na),
    PE = (t, e, n = new Map()) => {
      (qf(t, e.store, n), yo(t, Nb(e.store)));
    },
    _E = (t, e = new Uint8Array([0]), n = new an()) => {
      let r = Ob(e);
      PE(n, t, r);
      let o = [n.toUint8Array()];
      if (
        (t.store.pendingDs && o.push(t.store.pendingDs),
        t.store.pendingStructs && o.push(JE(t.store.pendingStructs.update, e)),
        o.length > 1)
      ) {
        if (n.constructor === br) return qE(o.map((i, s) => (s === 0 ? i : XE(i))));
        if (n.constructor === an) return Ra(o);
      }
      return o[0];
    },
    bo = (t, e) => _E(t, e, new br()),
    BE = (t) => {
      let e = new Map(),
        n = H(t.restDecoder);
      for (let r = 0; r < n; r++) {
        let o = H(t.restDecoder),
          i = H(t.restDecoder);
        e.set(o, i);
      }
      return e;
    },
    Ob = (t) => BE(new Aa(mr(t))),
    Db = (t, e) => (
      F(t.restEncoder, e.size),
      Rt(e.entries())
        .sort((n, r) => r[0] - n[0])
        .forEach(([n, r]) => {
          (F(t.restEncoder, n), F(t.restEncoder, r));
        }),
      t
    ),
    $E = (t, e) => Db(t, Yi(e.store)),
    zE = (t, e = new Oa()) => (t instanceof Map ? Db(e, t) : $E(e, t), e.toUint8Array()),
    wo = (t) => zE(t, new Ia()),
    If = class {
      constructor() {
        this.l = [];
      }
    },
    gb = () => new If(),
    yb = (t, e) => t.l.push(e),
    bb = (t, e) => {
      let n = t.l,
        r = n.length;
      ((t.l = n.filter((o) => e !== o)),
        r === t.l.length &&
          console.error("[yjs] Tried to remove event handler that doesn't exist."));
    },
    Rb = (t, e, n) => Mi(t.l, [e, n]),
    Dn = class {
      constructor(e, n) {
        ((this.client = e), (this.clock = n));
      }
    },
    Sa = (t, e) =>
      t === e || (t !== null && e !== null && t.client === e.client && t.clock === e.clock),
    $ = (t, e) => new Dn(t, e);
  var xo = (t) => {
      for (let [e, n] of t.doc.share.entries()) if (n === t) return e;
      throw me();
    },
    fo = (t, e) => {
      for (; e !== null; ) {
        if (e.parent === t) return !0;
        e = e.parent._item;
      }
      return !1;
    };
  var wr = class {
    constructor(e, n, r, o = 0) {
      ((this.type = e), (this.tname = n), (this.item = r), (this.assoc = o));
    }
  };
  var Of = class {
      constructor(e, n, r = 0) {
        ((this.type = e), (this.index = n), (this.assoc = r));
      }
    },
    UE = (t, e, n = 0) => new Of(t, e, n),
    Ca = (t, e, n) => {
      let r = null,
        o = null;
      return (
        t._item === null ? (o = xo(t)) : (r = $(t._item.id.client, t._item.id.clock)),
        new wr(r, o, e, n)
      );
    },
    Ua = (t, e, n = 0) => {
      let r = t._start;
      if (n < 0) {
        if (e === 0) return Ca(t, null, n);
        e--;
      }
      for (; r !== null; ) {
        if (!r.deleted && r.countable) {
          if (r.length > e) return Ca(t, $(r.id.client, r.id.clock + e), n);
          e -= r.length;
        }
        if (r.right === null && n < 0) return Ca(t, r.lastId, n);
        r = r.right;
      }
      return Ca(t, null, n);
    };
  var HE = (t, e) => {
      let n = uo(t, e),
        r = e.clock - n.id.clock;
      return { item: n, diff: r };
    },
    Lb = (t, e, n = !0) => {
      let r = e.store,
        o = t.item,
        i = t.type,
        s = t.tname,
        l = t.assoc,
        a = null,
        c = 0;
      if (o !== null) {
        if (se(r, o.client) <= o.clock) return null;
        let d = n ? Vf(r, o) : HE(r, o),
          u = d.item;
        if (!(u instanceof G)) return null;
        if (((a = u.parent), a._item === null || !a._item.deleted)) {
          c = u.deleted || !u.countable ? 0 : d.diff + (l >= 0 ? 0 : 1);
          let f = u.left;
          for (; f !== null; ) (!f.deleted && f.countable && (c += f.length), (f = f.left));
        }
      } else {
        if (s !== null) a = e.get(s);
        else if (i !== null) {
          if (se(r, i.client) <= i.clock) return null;
          let { item: d } = n ? Vf(r, i) : { item: uo(r, i) };
          if (d instanceof G && d.content instanceof gt) a = d.content.type;
          else return null;
        } else throw me();
        l >= 0 ? (c = a._length) : (c = 0);
      }
      return UE(a, c, t.assoc);
    };
  var ho = class {
    constructor(e, n) {
      ((this.ds = e), (this.sv = n));
    }
  };
  var Ha = (t, e) => new ho(t, e),
    __ = Ha(za(), new Map()),
    Fa = (t) => Ha(Nb(t.store), Yi(t.store)),
    yr = (t, e) =>
      e === void 0
        ? !t.deleted
        : e.sv.has(t.id.client) && (e.sv.get(t.id.client) || 0) > t.id.clock && !Sr(e.ds, t.id),
    Df = (t, e) => {
      let n = ft(t.meta, Df, wt),
        r = t.doc.store;
      n.has(e) ||
        (e.sv.forEach((o, i) => {
          o < se(r, i) && Xe(t, $(i, o));
        }),
        ln(t, e.ds, (o) => {}),
        n.add(e));
    };
  var Da = class {
      constructor() {
        ((this.clients = new Map()), (this.pendingStructs = null), (this.pendingDs = null));
      }
    },
    Yi = (t) => {
      let e = new Map();
      return (
        t.clients.forEach((n, r) => {
          let o = n[n.length - 1];
          e.set(r, o.id.clock + o.length);
        }),
        e
      );
    },
    se = (t, e) => {
      let n = t.clients.get(e);
      if (n === void 0) return 0;
      let r = n[n.length - 1];
      return r.id.clock + r.length;
    },
    Pb = (t, e) => {
      let n = t.clients.get(e.id.client);
      if (n === void 0) ((n = []), t.clients.set(e.id.client, n));
      else {
        let r = n[n.length - 1];
        if (r.id.clock + r.length !== e.id.clock) throw me();
      }
      n.push(e);
    },
    mt = (t, e) => {
      let n = 0,
        r = t.length - 1,
        o = t[r],
        i = o.id.clock;
      if (i === e) return r;
      let s = Te((e / (i + o.length - 1)) * r);
      for (; n <= r; ) {
        if (((o = t[s]), (i = o.id.clock), i <= e)) {
          if (e < i + o.length) return s;
          n = s + 1;
        } else r = s - 1;
        s = Te((n + r) / 2);
      }
      throw me();
    },
    FE = (t, e) => {
      let n = t.clients.get(e.client);
      return n[mt(n, e.clock)];
    },
    uo = FE,
    Rf = (t, e, n) => {
      let r = mt(e, n),
        o = e[r];
      return o.id.clock < n && o instanceof G
        ? (e.splice(r + 1, 0, $a(t, o, n - o.id.clock)), r + 1)
        : r;
    },
    Xe = (t, e) => {
      let n = t.doc.store.clients.get(e.client);
      return n[Rf(t, n, e.clock)];
    },
    wb = (t, e, n) => {
      let r = e.clients.get(n.client),
        o = mt(r, n.clock),
        i = r[o];
      return (
        n.clock !== i.id.clock + i.length - 1 &&
          i.constructor !== Qe &&
          r.splice(o + 1, 0, $a(t, i, n.clock - i.id.clock + 1)),
        i
      );
    },
    VE = (t, e, n) => {
      let r = t.clients.get(e.id.client);
      r[mt(r, e.id.clock)] = n;
    },
    _b = (t, e, n, r, o) => {
      if (r === 0) return;
      let i = n + r,
        s = Rf(t, e, n),
        l;
      do ((l = e[s++]), i < l.id.clock + l.length && Rf(t, e, i), o(l));
      while (s < e.length && e[s].id.clock < i);
    },
    Lf = class {
      constructor(e, n, r) {
        ((this.doc = e),
          (this.deleteSet = new Rn()),
          (this.beforeState = Yi(e.store)),
          (this.afterState = new Map()),
          (this.changed = new Map()),
          (this.changedParentTypes = new Map()),
          (this._mergeStructs = []),
          (this.origin = n),
          (this.meta = new Map()),
          (this.local = r),
          (this.subdocsAdded = new Set()),
          (this.subdocsRemoved = new Set()),
          (this.subdocsLoaded = new Set()),
          (this._needFormattingCleanup = !1));
      }
    },
    xb = (t, e) =>
      e.deleteSet.clients.size === 0 && !f0(e.afterState, (n, r) => e.beforeState.get(r) !== n)
        ? !1
        : (jf(e.deleteSet), RE(t, e), yo(t, e.deleteSet), !0),
    kb = (t, e, n) => {
      let r = e._item;
      (r === null || (r.id.clock < (t.beforeState.get(r.id.client) || 0) && !r.deleted)) &&
        ft(t.changed, e, wt).add(n);
    },
    va = (t, e) => {
      let n = t[e],
        r = t[e - 1],
        o = e;
      for (; o > 0; n = r, r = t[--o - 1]) {
        if (r.deleted === n.deleted && r.constructor === n.constructor && r.mergeWith(n)) {
          n instanceof G &&
            n.parentSub !== null &&
            n.parent._map.get(n.parentSub) === n &&
            n.parent._map.set(n.parentSub, r);
          continue;
        }
        break;
      }
      let i = e - o;
      return (i && t.splice(e + 1 - i, i), i);
    },
    WE = (t, e, n) => {
      for (let [r, o] of t.clients.entries()) {
        let i = e.clients.get(r);
        for (let s = o.length - 1; s >= 0; s--) {
          let l = o[s],
            a = l.clock + l.len;
          for (let c = mt(i, l.clock), d = i[c]; c < i.length && d.id.clock < a; d = i[++c]) {
            let u = i[c];
            if (l.clock + l.len <= u.id.clock) break;
            u instanceof G && u.deleted && !u.keep && n(u) && u.gc(e, !1);
          }
        }
      }
    },
    jE = (t, e) => {
      t.clients.forEach((n, r) => {
        let o = e.clients.get(r);
        for (let i = n.length - 1; i >= 0; i--) {
          let s = n[i],
            l = on(o.length - 1, 1 + mt(o, s.clock + s.len - 1));
          for (let a = l, c = o[a]; a > 0 && c.id.clock >= s.clock; c = o[a]) a -= 1 + va(o, a);
        }
      });
    };
  var Bb = (t, e) => {
      if (e < t.length) {
        let n = t[e],
          r = n.doc,
          o = r.store,
          i = n.deleteSet,
          s = n._mergeStructs;
        try {
          (jf(i), (n.afterState = Yi(n.doc.store)), r.emit('beforeObserverCalls', [n, r]));
          let l = [];
          (n.changed.forEach((a, c) =>
            l.push(() => {
              (c._item === null || !c._item.deleted) && c._callObserver(n, a);
            })
          ),
            l.push(() => {
              n.changedParentTypes.forEach((a, c) => {
                c._dEH.l.length > 0 &&
                  (c._item === null || !c._item.deleted) &&
                  ((a = a.filter((d) => d.target._item === null || !d.target._item.deleted)),
                  a.forEach((d) => {
                    ((d.currentTarget = c), (d._path = null));
                  }),
                  a.sort((d, u) => d.path.length - u.path.length),
                  Rb(c._dEH, a, n));
              });
            }),
            l.push(() => r.emit('afterTransaction', [n, r])),
            Mi(l, []),
            n._needFormattingCleanup && aA(n));
        } finally {
          (r.gc && WE(i, o, r.gcFilter),
            jE(i, o),
            n.afterState.forEach((d, u) => {
              let f = n.beforeState.get(u) || 0;
              if (f !== d) {
                let h = o.clients.get(u),
                  p = ht(mt(h, f), 1);
                for (let m = h.length - 1; m >= p; ) m -= 1 + va(h, m);
              }
            }));
          for (let d = s.length - 1; d >= 0; d--) {
            let { client: u, clock: f } = s[d].id,
              h = o.clients.get(u),
              p = mt(h, f);
            (p + 1 < h.length && va(h, p + 1) > 1) || (p > 0 && va(h, p));
          }
          if (
            (!n.local &&
              n.afterState.get(r.clientID) !== n.beforeState.get(r.clientID) &&
              (cb(
                co,
                Di,
                '[yjs] ',
                Ri,
                Li,
                'Changed the client-id because another client seems to be using it.'
              ),
              (r.clientID = Ib())),
            r.emit('afterTransactionCleanup', [n, r]),
            r._observers.has('update'))
          ) {
            let d = new br();
            xb(d, n) && r.emit('update', [d.toUint8Array(), n.origin, r, n]);
          }
          if (r._observers.has('updateV2')) {
            let d = new an();
            xb(d, n) && r.emit('updateV2', [d.toUint8Array(), n.origin, r, n]);
          }
          let { subdocsAdded: l, subdocsLoaded: a, subdocsRemoved: c } = n;
          ((l.size > 0 || c.size > 0 || a.size > 0) &&
            (l.forEach((d) => {
              ((d.clientID = r.clientID),
                d.collectionid == null && (d.collectionid = r.collectionid),
                r.subdocs.add(d));
            }),
            c.forEach((d) => r.subdocs.delete(d)),
            r.emit('subdocs', [{ loaded: a, added: l, removed: c }, r, n]),
            c.forEach((d) => d.destroy())),
            t.length <= e + 1
              ? ((r._transactionCleanups = []), r.emit('afterAllTransactions', [r, t]))
              : Bb(t, e + 1));
        }
      }
    },
    X = (t, e, n = null, r = !0) => {
      let o = t._transactionCleanups,
        i = !1,
        s = null;
      t._transaction === null &&
        ((i = !0),
        (t._transaction = new Lf(t, n, r)),
        o.push(t._transaction),
        o.length === 1 && t.emit('beforeAllTransactions', [t]),
        t.emit('beforeTransaction', [t._transaction, t]));
      try {
        s = e(t._transaction);
      } finally {
        if (i) {
          let l = t._transaction === o[0];
          ((t._transaction = null), l && Bb(o, 0));
        }
      }
      return s;
    },
    Pf = class {
      constructor(e, n) {
        ((this.insertions = n), (this.deletions = e), (this.meta = new Map()));
      }
    },
    Sb = (t, e, n) => {
      ln(t, n.deletions, (r) => {
        r instanceof G && e.scope.some((o) => o === t.doc || fo(o, r)) && eh(r, !1);
      });
    },
    Cb = (t, e, n) => {
      let r = null,
        o = t.doc,
        i = t.scope;
      X(
        o,
        (l) => {
          for (; e.length > 0 && t.currStackItem === null; ) {
            let a = o.store,
              c = e.pop(),
              d = new Set(),
              u = [],
              f = !1;
            (ln(l, c.insertions, (h) => {
              if (h instanceof G) {
                if (h.redone !== null) {
                  let { item: p, diff: m } = Vf(a, h.id);
                  (m > 0 && (p = Xe(l, $(p.id.client, p.id.clock + m))), (h = p));
                }
                !h.deleted && i.some((p) => p === l.doc || fo(p, h)) && u.push(h);
              }
            }),
              ln(l, c.deletions, (h) => {
                h instanceof G &&
                  i.some((p) => p === l.doc || fo(p, h)) &&
                  !Sr(c.insertions, h.id) &&
                  d.add(h);
              }),
              d.forEach((h) => {
                f = tw(l, h, d, c.insertions, t.ignoreRemoteMapChanges, t) !== null || f;
              }));
            for (let h = u.length - 1; h >= 0; h--) {
              let p = u[h];
              t.deleteFilter(p) && (p.delete(l), (f = !0));
            }
            t.currStackItem = f ? c : null;
          }
          (l.changed.forEach((a, c) => {
            a.has(null) && c._searchMarker && (c._searchMarker.length = 0);
          }),
            (r = l));
        },
        t
      );
      let s = t.currStackItem;
      if (s != null) {
        let l = r.changedParentTypes;
        (t.emit('stack-item-popped', [
          { stackItem: s, type: n, changedParentTypes: l, origin: t },
          t,
        ]),
          (t.currStackItem = null));
      }
      return s;
    },
    po = class extends mi {
      constructor(
        e,
        {
          captureTimeout: n = 500,
          captureTransaction: r = (a) => !0,
          deleteFilter: o = () => !0,
          trackedOrigins: i = new Set([null]),
          ignoreRemoteMapChanges: s = !1,
          doc: l = rn(e) ? e[0].doc : e instanceof Bt ? e : e.doc,
        } = {}
      ) {
        (super(),
          (this.scope = []),
          (this.doc = l),
          this.addToScope(e),
          (this.deleteFilter = o),
          i.add(this),
          (this.trackedOrigins = i),
          (this.captureTransaction = r),
          (this.undoStack = []),
          (this.redoStack = []),
          (this.undoing = !1),
          (this.redoing = !1),
          (this.currStackItem = null),
          (this.lastChange = 0),
          (this.ignoreRemoteMapChanges = s),
          (this.captureTimeout = n),
          (this.afterTransactionHandler = (a) => {
            if (
              !this.captureTransaction(a) ||
              !this.scope.some((g) => a.changedParentTypes.has(g) || g === this.doc) ||
              (!this.trackedOrigins.has(a.origin) &&
                (!a.origin || !this.trackedOrigins.has(a.origin.constructor)))
            )
              return;
            let c = this.undoing,
              d = this.redoing,
              u = c ? this.redoStack : this.undoStack;
            c ? this.stopCapturing() : d || this.clear(!1, !0);
            let f = new Rn();
            a.afterState.forEach((g, y) => {
              let b = a.beforeState.get(y) || 0,
                x = g - b;
              x > 0 && Bi(f, y, b, x);
            });
            let h = ra(),
              p = !1;
            if (
              this.lastChange > 0 &&
              h - this.lastChange < this.captureTimeout &&
              u.length > 0 &&
              !c &&
              !d
            ) {
              let g = u[u.length - 1];
              ((g.deletions = Af([g.deletions, a.deleteSet])),
                (g.insertions = Af([g.insertions, f])));
            } else (u.push(new Pf(a.deleteSet, f)), (p = !0));
            (!c && !d && (this.lastChange = h),
              ln(a, a.deleteSet, (g) => {
                g instanceof G && this.scope.some((y) => y === a.doc || fo(y, g)) && eh(g, !0);
              }));
            let m = [
              {
                stackItem: u[u.length - 1],
                origin: a.origin,
                type: c ? 'redo' : 'undo',
                changedParentTypes: a.changedParentTypes,
              },
              this,
            ];
            p ? this.emit('stack-item-added', m) : this.emit('stack-item-updated', m);
          }),
          this.doc.on('afterTransaction', this.afterTransactionHandler),
          this.doc.on('destroy', () => {
            this.destroy();
          }));
      }
      addToScope(e) {
        let n = new Set(this.scope);
        ((e = rn(e) ? e : [e]),
          e.forEach((r) => {
            n.has(r) ||
              (n.add(r),
              (r instanceof ue ? r.doc !== this.doc : r !== this.doc) &&
                vf('[yjs#509] Not same Y.Doc'),
              this.scope.push(r));
          }));
      }
      addTrackedOrigin(e) {
        this.trackedOrigins.add(e);
      }
      removeTrackedOrigin(e) {
        this.trackedOrigins.delete(e);
      }
      clear(e = !0, n = !0) {
        ((e && this.canUndo()) || (n && this.canRedo())) &&
          this.doc.transact((r) => {
            (e && (this.undoStack.forEach((o) => Sb(r, this, o)), (this.undoStack = [])),
              n && (this.redoStack.forEach((o) => Sb(r, this, o)), (this.redoStack = [])),
              this.emit('stack-cleared', [{ undoStackCleared: e, redoStackCleared: n }]));
          });
      }
      stopCapturing() {
        this.lastChange = 0;
      }
      undo() {
        this.undoing = !0;
        let e;
        try {
          e = Cb(this, this.undoStack, 'undo');
        } finally {
          this.undoing = !1;
        }
        return e;
      }
      redo() {
        this.redoing = !0;
        let e;
        try {
          e = Cb(this, this.redoStack, 'redo');
        } finally {
          this.redoing = !1;
        }
        return e;
      }
      canUndo() {
        return this.undoStack.length > 0;
      }
      canRedo() {
        return this.redoStack.length > 0;
      }
      destroy() {
        (this.trackedOrigins.delete(this),
          this.doc.off('afterTransaction', this.afterTransactionHandler),
          super.destroy());
      }
    };
  function* KE(t) {
    let e = H(t.restDecoder);
    for (let n = 0; n < e; n++) {
      let r = H(t.restDecoder),
        o = t.readClient(),
        i = H(t.restDecoder);
      for (let s = 0; s < r; s++) {
        let l = t.readInfo();
        if (l === 10) {
          let a = H(t.restDecoder);
          (yield new Ze($(o, i), a), (i += a));
        } else if ((31 & l) !== 0) {
          let a = (l & 192) === 0,
            c = new G(
              $(o, i),
              null,
              (l & 128) === 128 ? t.readLeftID() : null,
              null,
              (l & 64) === 64 ? t.readRightID() : null,
              a ? (t.readParentInfo() ? t.readString() : t.readLeftID()) : null,
              a && (l & 32) === 32 ? t.readString() : null,
              nw(t, l)
            );
          (yield c, (i += c.length));
        } else {
          let a = t.readLen();
          (yield new Qe($(o, i), a), (i += a));
        }
      }
    }
  }
  var $i = class {
    constructor(e, n) {
      ((this.gen = KE(e)),
        (this.curr = null),
        (this.done = !1),
        (this.filterSkips = n),
        this.next());
    }
    next() {
      do this.curr = this.gen.next().value || null;
      while (this.filterSkips && this.curr !== null && this.curr.constructor === Ze);
      return this.curr;
    }
  };
  var zi = class {
      constructor(e) {
        ((this.currClient = 0),
          (this.startClock = 0),
          (this.written = 0),
          (this.encoder = e),
          (this.clientStructs = []));
      }
    },
    qE = (t) => Ra(t, Na, br);
  var YE = (t, e) => {
      if (t.constructor === Qe) {
        let { client: n, clock: r } = t.id;
        return new Qe($(n, r + e), t.length - e);
      } else if (t.constructor === Ze) {
        let { client: n, clock: r } = t.id;
        return new Ze($(n, r + e), t.length - e);
      } else {
        let n = t,
          { client: r, clock: o } = n.id;
        return new G(
          $(r, o + e),
          null,
          $(r, o + e - 1),
          null,
          n.rightOrigin,
          n.parent,
          n.parentSub,
          n.content.splice(e)
        );
      }
    },
    Ra = (t, e = Ln, n = an) => {
      if (t.length === 1) return t[0];
      let r = t.map((d) => new e(mr(d))),
        o = r.map((d) => new $i(d, !0)),
        i = null,
        s = new n(),
        l = new zi(s);
      for (
        ;
        (o = o.filter((f) => f.curr !== null)),
          o.sort((f, h) => {
            if (f.curr.id.client === h.curr.id.client) {
              let p = f.curr.id.clock - h.curr.id.clock;
              return p === 0
                ? f.curr.constructor === h.curr.constructor
                  ? 0
                  : f.curr.constructor === Ze
                    ? 1
                    : -1
                : p;
            } else return h.curr.id.client - f.curr.id.client;
          }),
          o.length !== 0;
      ) {
        let d = o[0],
          u = d.curr.id.client;
        if (i !== null) {
          let f = d.curr,
            h = !1;
          for (
            ;
            f !== null &&
            f.id.clock + f.length <= i.struct.id.clock + i.struct.length &&
            f.id.client >= i.struct.id.client;
          )
            ((f = d.next()), (h = !0));
          if (
            f === null ||
            f.id.client !== u ||
            (h && f.id.clock > i.struct.id.clock + i.struct.length)
          )
            continue;
          if (u !== i.struct.id.client)
            (In(l, i.struct, i.offset), (i = { struct: f, offset: 0 }), d.next());
          else if (i.struct.id.clock + i.struct.length < f.id.clock)
            if (i.struct.constructor === Ze)
              i.struct.length = f.id.clock + f.length - i.struct.id.clock;
            else {
              In(l, i.struct, i.offset);
              let p = f.id.clock - i.struct.id.clock - i.struct.length;
              i = { struct: new Ze($(u, i.struct.id.clock + i.struct.length), p), offset: 0 };
            }
          else {
            let p = i.struct.id.clock + i.struct.length - f.id.clock;
            (p > 0 && (i.struct.constructor === Ze ? (i.struct.length -= p) : (f = YE(f, p))),
              i.struct.mergeWith(f) ||
                (In(l, i.struct, i.offset), (i = { struct: f, offset: 0 }), d.next()));
          }
        } else ((i = { struct: d.curr, offset: 0 }), d.next());
        for (
          let f = d.curr;
          f !== null &&
          f.id.client === u &&
          f.id.clock === i.struct.id.clock + i.struct.length &&
          f.constructor !== Ze;
          f = d.next()
        )
          (In(l, i.struct, i.offset), (i = { struct: f, offset: 0 }));
      }
      (i !== null && (In(l, i.struct, i.offset), (i = null)), Jf(l));
      let a = r.map((d) => Kf(d)),
        c = Af(a);
      return (yo(s, c), s.toUint8Array());
    },
    JE = (t, e, n = Ln, r = an) => {
      let o = Ob(e),
        i = new r(),
        s = new zi(i),
        l = new n(mr(t)),
        a = new $i(l, !1);
      for (; a.curr; ) {
        let d = a.curr,
          u = d.id.client,
          f = o.get(u) || 0;
        if (a.curr.constructor === Ze) {
          a.next();
          continue;
        }
        if (d.id.clock + d.length > f)
          for (In(s, d, ht(f - d.id.clock, 0)), a.next(); a.curr && a.curr.id.client === u; )
            (In(s, a.curr, 0), a.next());
        else
          for (; a.curr && a.curr.id.client === u && a.curr.id.clock + a.curr.length <= f; )
            a.next();
      }
      Jf(s);
      let c = Kf(l);
      return (yo(i, c), i.toUint8Array());
    };
  var $b = (t) => {
      t.written > 0 &&
        (t.clientStructs.push({ written: t.written, restEncoder: pt(t.encoder.restEncoder) }),
        (t.encoder.restEncoder = Zr()),
        (t.written = 0));
    },
    In = (t, e, n) => {
      (t.written > 0 && t.currClient !== e.id.client && $b(t),
        t.written === 0 &&
          ((t.currClient = e.id.client),
          t.encoder.writeClient(e.id.client),
          F(t.encoder.restEncoder, e.id.clock + n)),
        e.write(t.encoder, n),
        t.written++);
    },
    Jf = (t) => {
      $b(t);
      let e = t.encoder.restEncoder;
      F(e, t.clientStructs.length);
      for (let n = 0; n < t.clientStructs.length; n++) {
        let r = t.clientStructs[n];
        (F(e, r.written), wi(e, r.restEncoder));
      }
    },
    GE = (t, e, n, r) => {
      let o = new n(mr(t)),
        i = new $i(o, !1),
        s = new r(),
        l = new zi(s);
      for (let c = i.curr; c !== null; c = i.next()) In(l, e(c), 0);
      Jf(l);
      let a = Kf(o);
      return (yo(s, a), s.toUint8Array());
    };
  var XE = (t) => GE(t, $0, Ln, br),
    Mb = 'You must not compute changes after the event-handler fired.',
    mo = class {
      constructor(e, n) {
        ((this.target = e),
          (this.currentTarget = e),
          (this.transaction = n),
          (this._changes = null),
          (this._keys = null),
          (this._delta = null),
          (this._path = null));
      }
      get path() {
        return this._path || (this._path = QE(this.currentTarget, this.target));
      }
      deletes(e) {
        return Sr(this.transaction.deleteSet, e.id);
      }
      get keys() {
        if (this._keys === null) {
          if (this.transaction.doc._transactionCleanups.length === 0) throw nt(Mb);
          let e = new Map(),
            n = this.target;
          (this.transaction.changed.get(n).forEach((o) => {
            if (o !== null) {
              let i = n._map.get(o),
                s,
                l;
              if (this.adds(i)) {
                let a = i.left;
                for (; a !== null && this.adds(a); ) a = a.left;
                if (this.deletes(i))
                  if (a !== null && this.deletes(a))
                    ((s = 'delete'), (l = Yl(a.content.getContent())));
                  else return;
                else
                  a !== null && this.deletes(a)
                    ? ((s = 'update'), (l = Yl(a.content.getContent())))
                    : ((s = 'add'), (l = void 0));
              } else if (this.deletes(i)) ((s = 'delete'), (l = Yl(i.content.getContent())));
              else return;
              e.set(o, { action: s, oldValue: l });
            }
          }),
            (this._keys = e));
        }
        return this._keys;
      }
      get delta() {
        return this.changes.delta;
      }
      adds(e) {
        return e.id.clock >= (this.transaction.beforeState.get(e.id.client) || 0);
      }
      get changes() {
        let e = this._changes;
        if (e === null) {
          if (this.transaction.doc._transactionCleanups.length === 0) throw nt(Mb);
          let n = this.target,
            r = wt(),
            o = wt(),
            i = [];
          if (
            ((e = { added: r, deleted: o, delta: i, keys: this.keys }),
            this.transaction.changed.get(n).has(null))
          ) {
            let l = null,
              a = () => {
                l && i.push(l);
              };
            for (let c = n._start; c !== null; c = c.right)
              c.deleted
                ? this.deletes(c) &&
                  !this.adds(c) &&
                  ((l === null || l.delete === void 0) && (a(), (l = { delete: 0 })),
                  (l.delete += c.length),
                  o.add(c))
                : this.adds(c)
                  ? ((l === null || l.insert === void 0) && (a(), (l = { insert: [] })),
                    (l.insert = l.insert.concat(c.content.getContent())),
                    r.add(c))
                  : ((l === null || l.retain === void 0) && (a(), (l = { retain: 0 })),
                    (l.retain += c.length));
            l !== null && l.retain === void 0 && a();
          }
          this._changes = e;
        }
        return e;
      }
    },
    QE = (t, e) => {
      let n = [];
      for (; e._item !== null && e !== t; ) {
        if (e._item.parentSub !== null) n.unshift(e._item.parentSub);
        else {
          let r = 0,
            o = e._item.parent._start;
          for (; o !== e._item && o !== null; )
            (!o.deleted && o.countable && (r += o.length), (o = o.right));
          n.unshift(r);
        }
        e = e._item.parent;
      }
      return n;
    },
    _e = () => {
      vf('Invalid access: Add Yjs type to a document before reading data.');
    },
    zb = 80,
    Gf = 0,
    _f = class {
      constructor(e, n) {
        ((e.marker = !0), (this.p = e), (this.index = n), (this.timestamp = Gf++));
      }
    },
    ZE = (t) => {
      t.timestamp = Gf++;
    },
    Ub = (t, e, n) => {
      ((t.p.marker = !1), (t.p = e), (e.marker = !0), (t.index = n), (t.timestamp = Gf++));
    },
    eA = (t, e, n) => {
      if (t.length >= zb) {
        let r = t.reduce((o, i) => (o.timestamp < i.timestamp ? o : i));
        return (Ub(r, e, n), r);
      } else {
        let r = new _f(e, n);
        return (t.push(r), r);
      }
    },
    Va = (t, e) => {
      if (t._start === null || e === 0 || t._searchMarker === null) return null;
      let n =
          t._searchMarker.length === 0
            ? null
            : t._searchMarker.reduce((i, s) => (lr(e - i.index) < lr(e - s.index) ? i : s)),
        r = t._start,
        o = 0;
      for (n !== null && ((r = n.p), (o = n.index), ZE(n)); r.right !== null && o < e; ) {
        if (!r.deleted && r.countable) {
          if (e < o + r.length) break;
          o += r.length;
        }
        r = r.right;
      }
      for (; r.left !== null && o > e; )
        ((r = r.left), !r.deleted && r.countable && (o -= r.length));
      for (
        ;
        r.left !== null &&
        r.left.id.client === r.id.client &&
        r.left.id.clock + r.left.length === r.id.clock;
      )
        ((r = r.left), !r.deleted && r.countable && (o -= r.length));
      return n !== null && lr(n.index - o) < r.parent.length / zb
        ? (Ub(n, r, o), n)
        : eA(t._searchMarker, r, o);
    },
    Ui = (t, e, n) => {
      for (let r = t.length - 1; r >= 0; r--) {
        let o = t[r];
        if (n > 0) {
          let i = o.p;
          for (i.marker = !1; i && (i.deleted || !i.countable); )
            ((i = i.left), i && !i.deleted && i.countable && (o.index -= i.length));
          if (i === null || i.marker === !0) {
            t.splice(r, 1);
            continue;
          }
          ((o.p = i), (i.marker = !0));
        }
        (e < o.index || (n > 0 && e === o.index)) && (o.index = ht(e, o.index + n));
      }
    };
  var Wa = (t, e, n) => {
      let r = t,
        o = e.changedParentTypes;
      for (; ft(o, t, () => []).push(n), t._item !== null; ) t = t._item.parent;
      Rb(r._eH, n, e);
    },
    ue = class {
      constructor() {
        ((this._item = null),
          (this._map = new Map()),
          (this._start = null),
          (this.doc = null),
          (this._length = 0),
          (this._eH = gb()),
          (this._dEH = gb()),
          (this._searchMarker = null));
      }
      get parent() {
        return this._item ? this._item.parent : null;
      }
      _integrate(e, n) {
        ((this.doc = e), (this._item = n));
      }
      _copy() {
        throw Fe();
      }
      clone() {
        throw Fe();
      }
      _write(e) {}
      get _first() {
        let e = this._start;
        for (; e !== null && e.deleted; ) e = e.right;
        return e;
      }
      _callObserver(e, n) {
        !e.local && this._searchMarker && (this._searchMarker.length = 0);
      }
      observe(e) {
        yb(this._eH, e);
      }
      observeDeep(e) {
        yb(this._dEH, e);
      }
      unobserve(e) {
        bb(this._eH, e);
      }
      unobserveDeep(e) {
        bb(this._dEH, e);
      }
      toJSON() {}
    },
    Hb = (t, e, n) => {
      (t.doc ?? _e(), e < 0 && (e = t._length + e), n < 0 && (n = t._length + n));
      let r = n - e,
        o = [],
        i = t._start;
      for (; i !== null && r > 0; ) {
        if (i.countable && !i.deleted) {
          let s = i.content.getContent();
          if (s.length <= e) e -= s.length;
          else {
            for (let l = e; l < s.length && r > 0; l++) (o.push(s[l]), r--);
            e = 0;
          }
        }
        i = i.right;
      }
      return o;
    },
    Fb = (t) => {
      t.doc ?? _e();
      let e = [],
        n = t._start;
      for (; n !== null; ) {
        if (n.countable && !n.deleted) {
          let r = n.content.getContent();
          for (let o = 0; o < r.length; o++) e.push(r[o]);
        }
        n = n.right;
      }
      return e;
    },
    Xf = (t, e) => {
      let n = [],
        r = t._start;
      for (; r !== null; ) {
        if (r.countable && yr(r, e)) {
          let o = r.content.getContent();
          for (let i = 0; i < o.length; i++) n.push(o[i]);
        }
        r = r.right;
      }
      return n;
    },
    Hi = (t, e) => {
      let n = 0,
        r = t._start;
      for (t.doc ?? _e(); r !== null; ) {
        if (r.countable && !r.deleted) {
          let o = r.content.getContent();
          for (let i = 0; i < o.length; i++) e(o[i], n++, t);
        }
        r = r.right;
      }
    },
    Vb = (t, e) => {
      let n = [];
      return (
        Hi(t, (r, o) => {
          n.push(e(r, o, t));
        }),
        n
      );
    },
    tA = (t) => {
      let e = t._start,
        n = null,
        r = 0;
      return {
        [Symbol.iterator]() {
          return this;
        },
        next: () => {
          if (n === null) {
            for (; e !== null && e.deleted; ) e = e.right;
            if (e === null) return { done: !0, value: void 0 };
            ((n = e.content.getContent()), (r = 0), (e = e.right));
          }
          let o = n[r++];
          return (n.length <= r && (n = null), { done: !1, value: o });
        },
      };
    },
    Wb = (t, e) => {
      t.doc ?? _e();
      let n = Va(t, e),
        r = t._start;
      for (n !== null && ((r = n.p), (e -= n.index)); r !== null; r = r.right)
        if (!r.deleted && r.countable) {
          if (e < r.length) return r.content.getContent()[e];
          e -= r.length;
        }
    },
    La = (t, e, n, r) => {
      let o = n,
        i = t.doc,
        s = i.clientID,
        l = i.store,
        a = n === null ? e._start : n.right,
        c = [],
        d = () => {
          c.length > 0 &&
            ((o = new G($(s, se(l, s)), o, o && o.lastId, a, a && a.id, e, null, new go(c))),
            o.integrate(t, 0),
            (c = []));
        };
      (r.forEach((u) => {
        if (u === null) c.push(u);
        else
          switch (u.constructor) {
            case Number:
            case Object:
            case Boolean:
            case Array:
            case String:
              c.push(u);
              break;
            default:
              switch ((d(), u.constructor)) {
                case Uint8Array:
                case ArrayBuffer:
                  ((o = new G(
                    $(s, se(l, s)),
                    o,
                    o && o.lastId,
                    a,
                    a && a.id,
                    e,
                    null,
                    new ji(new Uint8Array(u))
                  )),
                    o.integrate(t, 0));
                  break;
                case Bt:
                  ((o = new G($(s, se(l, s)), o, o && o.lastId, a, a && a.id, e, null, new Ki(u))),
                    o.integrate(t, 0));
                  break;
                default:
                  if (u instanceof ue)
                    ((o = new G(
                      $(s, se(l, s)),
                      o,
                      o && o.lastId,
                      a,
                      a && a.id,
                      e,
                      null,
                      new gt(u)
                    )),
                      o.integrate(t, 0));
                  else throw new Error('Unexpected content type in insert operation');
              }
          }
      }),
        d());
    },
    jb = () => nt('Length exceeded!'),
    Kb = (t, e, n, r) => {
      if (n > e._length) throw jb();
      if (n === 0) return (e._searchMarker && Ui(e._searchMarker, n, r.length), La(t, e, null, r));
      let o = n,
        i = Va(e, n),
        s = e._start;
      for (
        i !== null &&
        ((s = i.p),
        (n -= i.index),
        n === 0 && ((s = s.prev), (n += s && s.countable && !s.deleted ? s.length : 0)));
        s !== null;
        s = s.right
      )
        if (!s.deleted && s.countable) {
          if (n <= s.length) {
            n < s.length && Xe(t, $(s.id.client, s.id.clock + n));
            break;
          }
          n -= s.length;
        }
      return (e._searchMarker && Ui(e._searchMarker, o, r.length), La(t, e, s, r));
    },
    nA = (t, e, n) => {
      let o = (e._searchMarker || []).reduce((i, s) => (s.index > i.index ? s : i), {
        index: 0,
        p: e._start,
      }).p;
      if (o) for (; o.right; ) o = o.right;
      return La(t, e, o, n);
    },
    qb = (t, e, n, r) => {
      if (r === 0) return;
      let o = n,
        i = r,
        s = Va(e, n),
        l = e._start;
      for (s !== null && ((l = s.p), (n -= s.index)); l !== null && n > 0; l = l.right)
        !l.deleted &&
          l.countable &&
          (n < l.length && Xe(t, $(l.id.client, l.id.clock + n)), (n -= l.length));
      for (; r > 0 && l !== null; )
        (l.deleted ||
          (r < l.length && Xe(t, $(l.id.client, l.id.clock + r)), l.delete(t), (r -= l.length)),
          (l = l.right));
      if (r > 0) throw jb();
      e._searchMarker && Ui(e._searchMarker, o, -i + r);
    },
    Pa = (t, e, n) => {
      let r = e._map.get(n);
      r !== void 0 && r.delete(t);
    },
    Qf = (t, e, n, r) => {
      let o = e._map.get(n) || null,
        i = t.doc,
        s = i.clientID,
        l;
      if (r == null) l = new go([r]);
      else
        switch (r.constructor) {
          case Number:
          case Object:
          case Boolean:
          case Array:
          case String:
          case Date:
          case BigInt:
            l = new go([r]);
            break;
          case Uint8Array:
            l = new ji(r);
            break;
          case Bt:
            l = new Ki(r);
            break;
          default:
            if (r instanceof ue) l = new gt(r);
            else throw new Error('Unexpected content type');
        }
      new G($(s, se(i.store, s)), o, o && o.lastId, null, null, e, n, l).integrate(t, 0);
    },
    Zf = (t, e) => {
      t.doc ?? _e();
      let n = t._map.get(e);
      return n !== void 0 && !n.deleted ? n.content.getContent()[n.length - 1] : void 0;
    },
    Yb = (t) => {
      let e = {};
      return (
        t.doc ?? _e(),
        t._map.forEach((n, r) => {
          n.deleted || (e[r] = n.content.getContent()[n.length - 1]);
        }),
        e
      );
    },
    Jb = (t, e) => {
      t.doc ?? _e();
      let n = t._map.get(e);
      return n !== void 0 && !n.deleted;
    };
  var rA = (t, e) => {
      let n = {};
      return (
        t._map.forEach((r, o) => {
          let i = r;
          for (
            ;
            i !== null && (!e.sv.has(i.id.client) || i.id.clock >= (e.sv.get(i.id.client) || 0));
          )
            i = i.left;
          i !== null && yr(i, e) && (n[o] = i.content.getContent()[i.length - 1]);
        }),
        n
      );
    },
    Ma = (t) => (t.doc ?? _e(), fb(t._map.entries(), (e) => !e[1].deleted)),
    Bf = class extends mo {},
    _a = class t extends ue {
      constructor() {
        (super(), (this._prelimContent = []), (this._searchMarker = []));
      }
      static from(e) {
        let n = new t();
        return (n.push(e), n);
      }
      _integrate(e, n) {
        (super._integrate(e, n), this.insert(0, this._prelimContent), (this._prelimContent = null));
      }
      _copy() {
        return new t();
      }
      clone() {
        let e = new t();
        return (
          e.insert(
            0,
            this.toArray().map((n) => (n instanceof ue ? n.clone() : n))
          ),
          e
        );
      }
      get length() {
        return (this.doc ?? _e(), this._length);
      }
      _callObserver(e, n) {
        (super._callObserver(e, n), Wa(this, e, new Bf(this, e)));
      }
      insert(e, n) {
        this.doc !== null
          ? X(this.doc, (r) => {
              Kb(r, this, e, n);
            })
          : this._prelimContent.splice(e, 0, ...n);
      }
      push(e) {
        this.doc !== null
          ? X(this.doc, (n) => {
              nA(n, this, e);
            })
          : this._prelimContent.push(...e);
      }
      unshift(e) {
        this.insert(0, e);
      }
      delete(e, n = 1) {
        this.doc !== null
          ? X(this.doc, (r) => {
              qb(r, this, e, n);
            })
          : this._prelimContent.splice(e, n);
      }
      get(e) {
        return Wb(this, e);
      }
      toArray() {
        return Fb(this);
      }
      slice(e = 0, n = this.length) {
        return Hb(this, e, n);
      }
      toJSON() {
        return this.map((e) => (e instanceof ue ? e.toJSON() : e));
      }
      map(e) {
        return Vb(this, e);
      }
      forEach(e) {
        Hi(this, e);
      }
      [Symbol.iterator]() {
        return tA(this);
      }
      _write(e) {
        e.writeTypeRef(TA);
      }
    },
    oA = (t) => new _a(),
    $f = class extends mo {
      constructor(e, n, r) {
        (super(e, n), (this.keysChanged = r));
      }
    },
    Fi = class t extends ue {
      constructor(e) {
        (super(),
          (this._prelimContent = null),
          e === void 0 ? (this._prelimContent = new Map()) : (this._prelimContent = new Map(e)));
      }
      _integrate(e, n) {
        (super._integrate(e, n),
          this._prelimContent.forEach((r, o) => {
            this.set(o, r);
          }),
          (this._prelimContent = null));
      }
      _copy() {
        return new t();
      }
      clone() {
        let e = new t();
        return (
          this.forEach((n, r) => {
            e.set(r, n instanceof ue ? n.clone() : n);
          }),
          e
        );
      }
      _callObserver(e, n) {
        Wa(this, e, new $f(this, e, n));
      }
      toJSON() {
        this.doc ?? _e();
        let e = {};
        return (
          this._map.forEach((n, r) => {
            if (!n.deleted) {
              let o = n.content.getContent()[n.length - 1];
              e[r] = o instanceof ue ? o.toJSON() : o;
            }
          }),
          e
        );
      }
      get size() {
        return [...Ma(this)].length;
      }
      keys() {
        return ka(Ma(this), (e) => e[0]);
      }
      values() {
        return ka(Ma(this), (e) => e[1].content.getContent()[e[1].length - 1]);
      }
      entries() {
        return ka(Ma(this), (e) => [e[0], e[1].content.getContent()[e[1].length - 1]]);
      }
      forEach(e) {
        (this.doc ?? _e(),
          this._map.forEach((n, r) => {
            n.deleted || e(n.content.getContent()[n.length - 1], r, this);
          }));
      }
      [Symbol.iterator]() {
        return this.entries();
      }
      delete(e) {
        this.doc !== null
          ? X(this.doc, (n) => {
              Pa(n, this, e);
            })
          : this._prelimContent.delete(e);
      }
      set(e, n) {
        return (
          this.doc !== null
            ? X(this.doc, (r) => {
                Qf(r, this, e, n);
              })
            : this._prelimContent.set(e, n),
          n
        );
      }
      get(e) {
        return Zf(this, e);
      }
      has(e) {
        return Jb(this, e);
      }
      clear() {
        this.doc !== null
          ? X(this.doc, (e) => {
              this.forEach(function (n, r, o) {
                Pa(e, o, r);
              });
            })
          : this._prelimContent.clear();
      }
      _write(e) {
        e.writeTypeRef(vA);
      }
    },
    iA = (t) => new Fi(),
    On = (t, e) => t === e || (typeof t == 'object' && typeof e == 'object' && t && e && of(t, e)),
    Vi = class {
      constructor(e, n, r, o) {
        ((this.left = e), (this.right = n), (this.index = r), (this.currentAttributes = o));
      }
      forward() {
        (this.right === null && me(),
          this.right.content.constructor === le
            ? this.right.deleted || ko(this.currentAttributes, this.right.content)
            : this.right.deleted || (this.index += this.right.length),
          (this.left = this.right),
          (this.right = this.right.right));
      }
    },
    Tb = (t, e, n) => {
      for (; e.right !== null && n > 0; )
        (e.right.content.constructor === le
          ? e.right.deleted || ko(e.currentAttributes, e.right.content)
          : e.right.deleted ||
            (n < e.right.length && Xe(t, $(e.right.id.client, e.right.id.clock + n)),
            (e.index += e.right.length),
            (n -= e.right.length)),
          (e.left = e.right),
          (e.right = e.right.right));
      return e;
    },
    Ta = (t, e, n, r) => {
      let o = new Map(),
        i = r ? Va(e, n) : null;
      if (i) {
        let s = new Vi(i.p.left, i.p, i.index, o);
        return Tb(t, s, n - i.index);
      } else {
        let s = new Vi(null, e._start, 0, o);
        return Tb(t, s, n);
      }
    },
    Gb = (t, e, n, r) => {
      for (
        ;
        n.right !== null &&
        (n.right.deleted === !0 ||
          (n.right.content.constructor === le &&
            On(r.get(n.right.content.key), n.right.content.value)));
      )
        (n.right.deleted || r.delete(n.right.content.key), n.forward());
      let o = t.doc,
        i = o.clientID;
      r.forEach((s, l) => {
        let a = n.left,
          c = n.right,
          d = new G($(i, se(o.store, i)), a, a && a.lastId, c, c && c.id, e, null, new le(l, s));
        (d.integrate(t, 0), (n.right = d), n.forward());
      });
    },
    ko = (t, e) => {
      let { key: n, value: r } = e;
      r === null ? t.delete(n) : t.set(n, r);
    },
    Xb = (t, e) => {
      for (; t.right !== null; ) {
        if (
          !(
            t.right.deleted ||
            (t.right.content.constructor === le &&
              On(e[t.right.content.key] ?? null, t.right.content.value))
          )
        )
          break;
        t.forward();
      }
    },
    Qb = (t, e, n, r) => {
      let o = t.doc,
        i = o.clientID,
        s = new Map();
      for (let l in r) {
        let a = r[l],
          c = n.currentAttributes.get(l) ?? null;
        if (!On(c, a)) {
          s.set(l, c);
          let { left: d, right: u } = n;
          ((n.right = new G(
            $(i, se(o.store, i)),
            d,
            d && d.lastId,
            u,
            u && u.id,
            e,
            null,
            new le(l, a)
          )),
            n.right.integrate(t, 0),
            n.forward());
        }
      }
      return s;
    },
    Ef = (t, e, n, r, o) => {
      n.currentAttributes.forEach((f, h) => {
        o[h] === void 0 && (o[h] = null);
      });
      let i = t.doc,
        s = i.clientID;
      Xb(n, o);
      let l = Qb(t, e, n, o),
        a = r.constructor === String ? new xt(r) : r instanceof ue ? new gt(r) : new kr(r),
        { left: c, right: d, index: u } = n;
      (e._searchMarker && Ui(e._searchMarker, n.index, a.getLength()),
        (d = new G($(s, se(i.store, s)), c, c && c.lastId, d, d && d.id, e, null, a)),
        d.integrate(t, 0),
        (n.right = d),
        (n.index = u),
        n.forward(),
        Gb(t, e, n, l));
    },
    vb = (t, e, n, r, o) => {
      let i = t.doc,
        s = i.clientID;
      Xb(n, o);
      let l = Qb(t, e, n, o);
      e: for (
        ;
        n.right !== null &&
        (r > 0 || (l.size > 0 && (n.right.deleted || n.right.content.constructor === le)));
      ) {
        if (!n.right.deleted)
          switch (n.right.content.constructor) {
            case le: {
              let { key: a, value: c } = n.right.content,
                d = o[a];
              if (d !== void 0) {
                if (On(d, c)) l.delete(a);
                else {
                  if (r === 0) break e;
                  l.set(a, c);
                }
                n.right.delete(t);
              } else n.currentAttributes.set(a, c);
              break;
            }
            default:
              (r < n.right.length && Xe(t, $(n.right.id.client, n.right.id.clock + r)),
                (r -= n.right.length));
              break;
          }
        n.forward();
      }
      if (r > 0) {
        let a = '';
        for (; r > 0; r--)
          a += `
`;
        ((n.right = new G(
          $(s, se(i.store, s)),
          n.left,
          n.left && n.left.lastId,
          n.right,
          n.right && n.right.id,
          e,
          null,
          new xt(a)
        )),
          n.right.integrate(t, 0),
          n.forward());
      }
      Gb(t, e, n, l);
    },
    Zb = (t, e, n, r, o) => {
      let i = e,
        s = Pe();
      for (; i && (!i.countable || i.deleted); ) {
        if (!i.deleted && i.content.constructor === le) {
          let c = i.content;
          s.set(c.key, c);
        }
        i = i.right;
      }
      let l = 0,
        a = !1;
      for (; e !== i; ) {
        if ((n === e && (a = !0), !e.deleted)) {
          let c = e.content;
          if (c.constructor === le) {
            let { key: d, value: u } = c,
              f = r.get(d) ?? null;
            ((s.get(d) !== c || f === u) &&
              (e.delete(t),
              l++,
              !a &&
                (o.get(d) ?? null) === u &&
                f !== u &&
                (f === null ? o.delete(d) : o.set(d, f))),
              !a && !e.deleted && ko(o, c));
          }
        }
        e = e.right;
      }
      return l;
    },
    sA = (t, e) => {
      for (; e && e.right && (e.right.deleted || !e.right.countable); ) e = e.right;
      let n = new Set();
      for (; e && (e.deleted || !e.countable); ) {
        if (!e.deleted && e.content.constructor === le) {
          let r = e.content.key;
          n.has(r) ? e.delete(t) : n.add(r);
        }
        e = e.left;
      }
    },
    lA = (t) => {
      let e = 0;
      return (
        X(t.doc, (n) => {
          let r = t._start,
            o = t._start,
            i = Pe(),
            s = Kl(i);
          for (; o; )
            (o.deleted === !1 &&
              (o.content.constructor === le
                ? ko(s, o.content)
                : ((e += Zb(n, r, o, i, s)), (i = Kl(s)), (r = o))),
              (o = o.right));
        }),
        e
      );
    },
    aA = (t) => {
      let e = new Set(),
        n = t.doc;
      for (let [r, o] of t.afterState.entries()) {
        let i = t.beforeState.get(r) || 0;
        o !== i &&
          _b(t, n.store.clients.get(r), i, o, (s) => {
            !s.deleted && s.content.constructor === le && s.constructor !== Qe && e.add(s.parent);
          });
      }
      X(n, (r) => {
        ln(t, t.deleteSet, (o) => {
          if (o instanceof Qe || !o.parent._hasFormatting || e.has(o.parent)) return;
          let i = o.parent;
          o.content.constructor === le ? e.add(i) : sA(r, o);
        });
        for (let o of e) lA(o);
      });
    },
    Eb = (t, e, n) => {
      let r = n,
        o = Kl(e.currentAttributes),
        i = e.right;
      for (; n > 0 && e.right !== null; ) {
        if (e.right.deleted === !1)
          switch (e.right.content.constructor) {
            case gt:
            case kr:
            case xt:
              (n < e.right.length && Xe(t, $(e.right.id.client, e.right.id.clock + n)),
                (n -= e.right.length),
                e.right.delete(t));
              break;
          }
        e.forward();
      }
      i && Zb(t, i, e.right, o, e.currentAttributes);
      let s = (e.left || e.right).parent;
      return (s._searchMarker && Ui(s._searchMarker, e.index, -r + n), e);
    },
    zf = class extends mo {
      constructor(e, n, r) {
        (super(e, n),
          (this.childListChanged = !1),
          (this.keysChanged = new Set()),
          r.forEach((o) => {
            o === null ? (this.childListChanged = !0) : this.keysChanged.add(o);
          }));
      }
      get changes() {
        if (this._changes === null) {
          let e = { keys: this.keys, delta: this.delta, added: new Set(), deleted: new Set() };
          this._changes = e;
        }
        return this._changes;
      }
      get delta() {
        if (this._delta === null) {
          let e = this.target.doc,
            n = [];
          (X(e, (r) => {
            let o = new Map(),
              i = new Map(),
              s = this.target._start,
              l = null,
              a = {},
              c = '',
              d = 0,
              u = 0,
              f = () => {
                if (l !== null) {
                  let h = null;
                  switch (l) {
                    case 'delete':
                      (u > 0 && (h = { delete: u }), (u = 0));
                      break;
                    case 'insert':
                      ((typeof c == 'object' || c.length > 0) &&
                        ((h = { insert: c }),
                        o.size > 0 &&
                          ((h.attributes = {}),
                          o.forEach((p, m) => {
                            p !== null && (h.attributes[m] = p);
                          }))),
                        (c = ''));
                      break;
                    case 'retain':
                      (d > 0 && ((h = { retain: d }), B0(a) || (h.attributes = P0({}, a))),
                        (d = 0));
                      break;
                  }
                  (h && n.push(h), (l = null));
                }
              };
            for (; s !== null; ) {
              switch (s.content.constructor) {
                case gt:
                case kr:
                  this.adds(s)
                    ? this.deletes(s) || (f(), (l = 'insert'), (c = s.content.getContent()[0]), f())
                    : this.deletes(s)
                      ? (l !== 'delete' && (f(), (l = 'delete')), (u += 1))
                      : s.deleted || (l !== 'retain' && (f(), (l = 'retain')), (d += 1));
                  break;
                case xt:
                  this.adds(s)
                    ? this.deletes(s) ||
                      (l !== 'insert' && (f(), (l = 'insert')), (c += s.content.str))
                    : this.deletes(s)
                      ? (l !== 'delete' && (f(), (l = 'delete')), (u += s.length))
                      : s.deleted || (l !== 'retain' && (f(), (l = 'retain')), (d += s.length));
                  break;
                case le: {
                  let { key: h, value: p } = s.content;
                  if (this.adds(s)) {
                    if (!this.deletes(s)) {
                      let m = o.get(h) ?? null;
                      On(m, p)
                        ? p !== null && s.delete(r)
                        : (l === 'retain' && f(),
                          On(p, i.get(h) ?? null) ? delete a[h] : (a[h] = p));
                    }
                  } else if (this.deletes(s)) {
                    i.set(h, p);
                    let m = o.get(h) ?? null;
                    On(m, p) || (l === 'retain' && f(), (a[h] = m));
                  } else if (!s.deleted) {
                    i.set(h, p);
                    let m = a[h];
                    m !== void 0 &&
                      (On(m, p)
                        ? m !== null && s.delete(r)
                        : (l === 'retain' && f(), p === null ? delete a[h] : (a[h] = p)));
                  }
                  s.deleted || (l === 'insert' && f(), ko(o, s.content));
                  break;
                }
              }
              s = s.right;
            }
            for (f(); n.length > 0; ) {
              let h = n[n.length - 1];
              if (h.retain !== void 0 && h.attributes === void 0) n.pop();
              else break;
            }
          }),
            (this._delta = n));
        }
        return this._delta;
      }
    },
    cn = class t extends ue {
      constructor(e) {
        (super(),
          (this._pending = e !== void 0 ? [() => this.insert(0, e)] : []),
          (this._searchMarker = []),
          (this._hasFormatting = !1));
      }
      get length() {
        return (this.doc ?? _e(), this._length);
      }
      _integrate(e, n) {
        super._integrate(e, n);
        try {
          this._pending.forEach((r) => r());
        } catch (r) {
          console.error(r);
        }
        this._pending = null;
      }
      _copy() {
        return new t();
      }
      clone() {
        let e = new t();
        return (e.applyDelta(this.toDelta()), e);
      }
      _callObserver(e, n) {
        super._callObserver(e, n);
        let r = new zf(this, e, n);
        (Wa(this, e, r), !e.local && this._hasFormatting && (e._needFormattingCleanup = !0));
      }
      toString() {
        this.doc ?? _e();
        let e = '',
          n = this._start;
        for (; n !== null; )
          (!n.deleted && n.countable && n.content.constructor === xt && (e += n.content.str),
            (n = n.right));
        return e;
      }
      toJSON() {
        return this.toString();
      }
      applyDelta(e, { sanitize: n = !0 } = {}) {
        this.doc !== null
          ? X(this.doc, (r) => {
              let o = new Vi(null, this._start, 0, new Map());
              for (let i = 0; i < e.length; i++) {
                let s = e[i];
                if (s.insert !== void 0) {
                  let l =
                    !n &&
                    typeof s.insert == 'string' &&
                    i === e.length - 1 &&
                    o.right === null &&
                    s.insert.slice(-1) ===
                      `
`
                      ? s.insert.slice(0, -1)
                      : s.insert;
                  (typeof l != 'string' || l.length > 0) && Ef(r, this, o, l, s.attributes || {});
                } else
                  s.retain !== void 0
                    ? vb(r, this, o, s.retain, s.attributes || {})
                    : s.delete !== void 0 && Eb(r, o, s.delete);
              }
            })
          : this._pending.push(() => this.applyDelta(e));
      }
      toDelta(e, n, r) {
        this.doc ?? _e();
        let o = [],
          i = new Map(),
          s = this.doc,
          l = '',
          a = this._start;
        function c() {
          if (l.length > 0) {
            let u = {},
              f = !1;
            i.forEach((p, m) => {
              ((f = !0), (u[m] = p));
            });
            let h = { insert: l };
            (f && (h.attributes = u), o.push(h), (l = ''));
          }
        }
        let d = () => {
          for (; a !== null; ) {
            if (yr(a, e) || (n !== void 0 && yr(a, n)))
              switch (a.content.constructor) {
                case xt: {
                  let u = i.get('ychange');
                  (e !== void 0 && !yr(a, e)
                    ? (u === void 0 || u.user !== a.id.client || u.type !== 'removed') &&
                      (c(), i.set('ychange', r ? r('removed', a.id) : { type: 'removed' }))
                    : n !== void 0 && !yr(a, n)
                      ? (u === void 0 || u.user !== a.id.client || u.type !== 'added') &&
                        (c(), i.set('ychange', r ? r('added', a.id) : { type: 'added' }))
                      : u !== void 0 && (c(), i.delete('ychange')),
                    (l += a.content.str));
                  break;
                }
                case gt:
                case kr: {
                  c();
                  let u = { insert: a.content.getContent()[0] };
                  if (i.size > 0) {
                    let f = {};
                    ((u.attributes = f),
                      i.forEach((h, p) => {
                        f[p] = h;
                      }));
                  }
                  o.push(u);
                  break;
                }
                case le:
                  yr(a, e) && (c(), ko(i, a.content));
                  break;
              }
            a = a.right;
          }
          c();
        };
        return (
          e || n
            ? X(
                s,
                (u) => {
                  (e && Df(u, e), n && Df(u, n), d());
                },
                'cleanup'
              )
            : d(),
          o
        );
      }
      insert(e, n, r) {
        if (n.length <= 0) return;
        let o = this.doc;
        o !== null
          ? X(o, (i) => {
              let s = Ta(i, this, e, !r);
              (r ||
                ((r = {}),
                s.currentAttributes.forEach((l, a) => {
                  r[a] = l;
                })),
                Ef(i, this, s, n, r));
            })
          : this._pending.push(() => this.insert(e, n, r));
      }
      insertEmbed(e, n, r) {
        let o = this.doc;
        o !== null
          ? X(o, (i) => {
              let s = Ta(i, this, e, !r);
              Ef(i, this, s, n, r || {});
            })
          : this._pending.push(() => this.insertEmbed(e, n, r || {}));
      }
      delete(e, n) {
        if (n === 0) return;
        let r = this.doc;
        r !== null
          ? X(r, (o) => {
              Eb(o, Ta(o, this, e, !0), n);
            })
          : this._pending.push(() => this.delete(e, n));
      }
      format(e, n, r) {
        if (n === 0) return;
        let o = this.doc;
        o !== null
          ? X(o, (i) => {
              let s = Ta(i, this, e, !1);
              s.right !== null && vb(i, this, s, n, r);
            })
          : this._pending.push(() => this.format(e, n, r));
      }
      removeAttribute(e) {
        this.doc !== null
          ? X(this.doc, (n) => {
              Pa(n, this, e);
            })
          : this._pending.push(() => this.removeAttribute(e));
      }
      setAttribute(e, n) {
        this.doc !== null
          ? X(this.doc, (r) => {
              Qf(r, this, e, n);
            })
          : this._pending.push(() => this.setAttribute(e, n));
      }
      getAttribute(e) {
        return Zf(this, e);
      }
      getAttributes() {
        return Yb(this);
      }
      _write(e) {
        e.writeTypeRef(EA);
      }
    },
    cA = (t) => new cn(),
    Pi = class {
      constructor(e, n = () => !0) {
        ((this._filter = n),
          (this._root = e),
          (this._currentNode = e._start),
          (this._firstCall = !0),
          e.doc ?? _e());
      }
      [Symbol.iterator]() {
        return this;
      }
      next() {
        let e = this._currentNode,
          n = e && e.content && e.content.type;
        if (e !== null && (!this._firstCall || e.deleted || !this._filter(n)))
          do
            if (
              ((n = e.content.type),
              !e.deleted && (n.constructor === fe || n.constructor === xr) && n._start !== null)
            )
              e = n._start;
            else
              for (; e !== null; ) {
                let r = e.next;
                if (r !== null) {
                  e = r;
                  break;
                } else e.parent === this._root ? (e = null) : (e = e.parent._item);
              }
          while (e !== null && (e.deleted || !this._filter(e.content.type)));
        return (
          (this._firstCall = !1),
          e === null
            ? { value: void 0, done: !0 }
            : ((this._currentNode = e), { value: e.content.type, done: !1 })
        );
      }
    },
    xr = class t extends ue {
      constructor() {
        (super(), (this._prelimContent = []));
      }
      get firstChild() {
        let e = this._first;
        return e ? e.content.getContent()[0] : null;
      }
      _integrate(e, n) {
        (super._integrate(e, n), this.insert(0, this._prelimContent), (this._prelimContent = null));
      }
      _copy() {
        return new t();
      }
      clone() {
        let e = new t();
        return (
          e.insert(
            0,
            this.toArray().map((n) => (n instanceof ue ? n.clone() : n))
          ),
          e
        );
      }
      get length() {
        return (
          this.doc ?? _e(),
          this._prelimContent === null ? this._length : this._prelimContent.length
        );
      }
      createTreeWalker(e) {
        return new Pi(this, e);
      }
      querySelector(e) {
        e = e.toUpperCase();
        let r = new Pi(this, (o) => o.nodeName && o.nodeName.toUpperCase() === e).next();
        return r.done ? null : r.value;
      }
      querySelectorAll(e) {
        return (
          (e = e.toUpperCase()),
          Rt(new Pi(this, (n) => n.nodeName && n.nodeName.toUpperCase() === e))
        );
      }
      _callObserver(e, n) {
        Wa(this, e, new Uf(this, n, e));
      }
      toString() {
        return Vb(this, (e) => e.toString()).join('');
      }
      toJSON() {
        return this.toString();
      }
      toDOM(e = document, n = {}, r) {
        let o = e.createDocumentFragment();
        return (
          r !== void 0 && r._createAssociation(o, this),
          Hi(this, (i) => {
            o.insertBefore(i.toDOM(e, n, r), null);
          }),
          o
        );
      }
      insert(e, n) {
        this.doc !== null
          ? X(this.doc, (r) => {
              Kb(r, this, e, n);
            })
          : this._prelimContent.splice(e, 0, ...n);
      }
      insertAfter(e, n) {
        if (this.doc !== null)
          X(this.doc, (r) => {
            let o = e && e instanceof ue ? e._item : e;
            La(r, this, o, n);
          });
        else {
          let r = this._prelimContent,
            o = e === null ? 0 : r.findIndex((i) => i === e) + 1;
          if (o === 0 && e !== null) throw nt('Reference item not found');
          r.splice(o, 0, ...n);
        }
      }
      delete(e, n = 1) {
        this.doc !== null
          ? X(this.doc, (r) => {
              qb(r, this, e, n);
            })
          : this._prelimContent.splice(e, n);
      }
      toArray() {
        return Fb(this);
      }
      push(e) {
        this.insert(this.length, e);
      }
      unshift(e) {
        this.insert(0, e);
      }
      get(e) {
        return Wb(this, e);
      }
      slice(e = 0, n = this.length) {
        return Hb(this, e, n);
      }
      forEach(e) {
        Hi(this, e);
      }
      _write(e) {
        e.writeTypeRef(NA);
      }
    },
    dA = (t) => new xr(),
    fe = class t extends xr {
      constructor(e = 'UNDEFINED') {
        (super(), (this.nodeName = e), (this._prelimAttrs = new Map()));
      }
      get nextSibling() {
        let e = this._item ? this._item.next : null;
        return e ? e.content.type : null;
      }
      get prevSibling() {
        let e = this._item ? this._item.prev : null;
        return e ? e.content.type : null;
      }
      _integrate(e, n) {
        (super._integrate(e, n),
          this._prelimAttrs.forEach((r, o) => {
            this.setAttribute(o, r);
          }),
          (this._prelimAttrs = null));
      }
      _copy() {
        return new t(this.nodeName);
      }
      clone() {
        let e = new t(this.nodeName),
          n = this.getAttributes();
        return (
          _0(n, (r, o) => {
            e.setAttribute(o, r);
          }),
          e.insert(
            0,
            this.toArray().map((r) => (r instanceof ue ? r.clone() : r))
          ),
          e
        );
      }
      toString() {
        let e = this.getAttributes(),
          n = [],
          r = [];
        for (let l in e) r.push(l);
        r.sort();
        let o = r.length;
        for (let l = 0; l < o; l++) {
          let a = r[l];
          n.push(a + '="' + e[a] + '"');
        }
        let i = this.nodeName.toLocaleLowerCase(),
          s = n.length > 0 ? ' ' + n.join(' ') : '';
        return `<${i}${s}>${super.toString()}</${i}>`;
      }
      removeAttribute(e) {
        this.doc !== null
          ? X(this.doc, (n) => {
              Pa(n, this, e);
            })
          : this._prelimAttrs.delete(e);
      }
      setAttribute(e, n) {
        this.doc !== null
          ? X(this.doc, (r) => {
              Qf(r, this, e, n);
            })
          : this._prelimAttrs.set(e, n);
      }
      getAttribute(e) {
        return Zf(this, e);
      }
      hasAttribute(e) {
        return Jb(this, e);
      }
      getAttributes(e) {
        return e ? rA(this, e) : Yb(this);
      }
      toDOM(e = document, n = {}, r) {
        let o = e.createElement(this.nodeName),
          i = this.getAttributes();
        for (let s in i) {
          let l = i[s];
          typeof l == 'string' && o.setAttribute(s, l);
        }
        return (
          Hi(this, (s) => {
            o.appendChild(s.toDOM(e, n, r));
          }),
          r !== void 0 && r._createAssociation(o, this),
          o
        );
      }
      _write(e) {
        (e.writeTypeRef(AA), e.writeKey(this.nodeName));
      }
    },
    uA = (t) => new fe(t.readKey()),
    Uf = class extends mo {
      constructor(e, n, r) {
        (super(e, r),
          (this.childListChanged = !1),
          (this.attributesChanged = new Set()),
          n.forEach((o) => {
            o === null ? (this.childListChanged = !0) : this.attributesChanged.add(o);
          }));
      }
    },
    Hf = class t extends Fi {
      constructor(e) {
        (super(), (this.hookName = e));
      }
      _copy() {
        return new t(this.hookName);
      }
      clone() {
        let e = new t(this.hookName);
        return (
          this.forEach((n, r) => {
            e.set(r, n);
          }),
          e
        );
      }
      toDOM(e = document, n = {}, r) {
        let o = n[this.hookName],
          i;
        return (
          o !== void 0 ? (i = o.createDom(this)) : (i = document.createElement(this.hookName)),
          i.setAttribute('data-yjs-hook', this.hookName),
          r !== void 0 && r._createAssociation(i, this),
          i
        );
      }
      _write(e) {
        (e.writeTypeRef(IA), e.writeKey(this.hookName));
      }
    },
    fA = (t) => new Hf(t.readKey()),
    Ee = class t extends cn {
      get nextSibling() {
        let e = this._item ? this._item.next : null;
        return e ? e.content.type : null;
      }
      get prevSibling() {
        let e = this._item ? this._item.prev : null;
        return e ? e.content.type : null;
      }
      _copy() {
        return new t();
      }
      clone() {
        let e = new t();
        return (e.applyDelta(this.toDelta()), e);
      }
      toDOM(e = document, n, r) {
        let o = e.createTextNode(this.toString());
        return (r !== void 0 && r._createAssociation(o, this), o);
      }
      toString() {
        return this.toDelta()
          .map((e) => {
            let n = [];
            for (let o in e.attributes) {
              let i = [];
              for (let s in e.attributes[o]) i.push({ key: s, value: e.attributes[o][s] });
              (i.sort((s, l) => (s.key < l.key ? -1 : 1)), n.push({ nodeName: o, attrs: i }));
            }
            n.sort((o, i) => (o.nodeName < i.nodeName ? -1 : 1));
            let r = '';
            for (let o = 0; o < n.length; o++) {
              let i = n[o];
              r += `<${i.nodeName}`;
              for (let s = 0; s < i.attrs.length; s++) {
                let l = i.attrs[s];
                r += ` ${l.key}="${l.value}"`;
              }
              r += '>';
            }
            r += e.insert;
            for (let o = n.length - 1; o >= 0; o--) r += `</${n[o].nodeName}>`;
            return r;
          })
          .join('');
      }
      toJSON() {
        return this.toString();
      }
      _write(e) {
        e.writeTypeRef(OA);
      }
    },
    hA = (t) => new Ee(),
    Wi = class {
      constructor(e, n) {
        ((this.id = e), (this.length = n));
      }
      get deleted() {
        throw Fe();
      }
      mergeWith(e) {
        return !1;
      }
      write(e, n, r) {
        throw Fe();
      }
      integrate(e, n) {
        throw Fe();
      }
    },
    pA = 0,
    Qe = class extends Wi {
      get deleted() {
        return !0;
      }
      delete() {}
      mergeWith(e) {
        return this.constructor !== e.constructor ? !1 : ((this.length += e.length), !0);
      }
      integrate(e, n) {
        (n > 0 && ((this.id.clock += n), (this.length -= n)), Pb(e.doc.store, this));
      }
      write(e, n) {
        (e.writeInfo(pA), e.writeLen(this.length - n));
      }
      getMissing(e, n) {
        return null;
      }
    },
    ji = class t {
      constructor(e) {
        this.content = e;
      }
      getLength() {
        return 1;
      }
      getContent() {
        return [this.content];
      }
      isCountable() {
        return !0;
      }
      copy() {
        return new t(this.content);
      }
      splice(e) {
        throw Fe();
      }
      mergeWith(e) {
        return !1;
      }
      integrate(e, n) {}
      delete(e) {}
      gc(e) {}
      write(e, n) {
        e.writeBuf(this.content);
      }
      getRef() {
        return 3;
      }
    },
    mA = (t) => new ji(t.readBuf()),
    Ba = class t {
      constructor(e) {
        this.len = e;
      }
      getLength() {
        return this.len;
      }
      getContent() {
        return [];
      }
      isCountable() {
        return !1;
      }
      copy() {
        return new t(this.len);
      }
      splice(e) {
        let n = new t(this.len - e);
        return ((this.len = e), n);
      }
      mergeWith(e) {
        return ((this.len += e.len), !0);
      }
      integrate(e, n) {
        (Bi(e.deleteSet, n.id.client, n.id.clock, this.len), n.markDeleted());
      }
      delete(e) {}
      gc(e) {}
      write(e, n) {
        e.writeLen(this.len - n);
      }
      getRef() {
        return 1;
      }
    },
    gA = (t) => new Ba(t.readLen()),
    ew = (t, e) => new Bt({ guid: t, ...e, shouldLoad: e.shouldLoad || e.autoLoad || !1 }),
    Ki = class t {
      constructor(e) {
        (e._item &&
          console.error(
            'This document was already integrated as a sub-document. You should create a second instance instead with the same guid.'
          ),
          (this.doc = e));
        let n = {};
        ((this.opts = n),
          e.gc || (n.gc = !1),
          e.autoLoad && (n.autoLoad = !0),
          e.meta !== null && (n.meta = e.meta));
      }
      getLength() {
        return 1;
      }
      getContent() {
        return [this.doc];
      }
      isCountable() {
        return !0;
      }
      copy() {
        return new t(ew(this.doc.guid, this.opts));
      }
      splice(e) {
        throw Fe();
      }
      mergeWith(e) {
        return !1;
      }
      integrate(e, n) {
        ((this.doc._item = n),
          e.subdocsAdded.add(this.doc),
          this.doc.shouldLoad && e.subdocsLoaded.add(this.doc));
      }
      delete(e) {
        e.subdocsAdded.has(this.doc)
          ? e.subdocsAdded.delete(this.doc)
          : e.subdocsRemoved.add(this.doc);
      }
      gc(e) {}
      write(e, n) {
        (e.writeString(this.doc.guid), e.writeAny(this.opts));
      }
      getRef() {
        return 9;
      }
    },
    yA = (t) => new Ki(ew(t.readString(), t.readAny())),
    kr = class t {
      constructor(e) {
        this.embed = e;
      }
      getLength() {
        return 1;
      }
      getContent() {
        return [this.embed];
      }
      isCountable() {
        return !0;
      }
      copy() {
        return new t(this.embed);
      }
      splice(e) {
        throw Fe();
      }
      mergeWith(e) {
        return !1;
      }
      integrate(e, n) {}
      delete(e) {}
      gc(e) {}
      write(e, n) {
        e.writeJSON(this.embed);
      }
      getRef() {
        return 5;
      }
    },
    bA = (t) => new kr(t.readJSON()),
    le = class t {
      constructor(e, n) {
        ((this.key = e), (this.value = n));
      }
      getLength() {
        return 1;
      }
      getContent() {
        return [];
      }
      isCountable() {
        return !1;
      }
      copy() {
        return new t(this.key, this.value);
      }
      splice(e) {
        throw Fe();
      }
      mergeWith(e) {
        return !1;
      }
      integrate(e, n) {
        let r = n.parent;
        ((r._searchMarker = null), (r._hasFormatting = !0));
      }
      delete(e) {}
      gc(e) {}
      write(e, n) {
        (e.writeKey(this.key), e.writeJSON(this.value));
      }
      getRef() {
        return 6;
      }
    },
    wA = (t) => new le(t.readKey(), t.readJSON()),
    Ff = class t {
      constructor(e) {
        this.arr = e;
      }
      getLength() {
        return this.arr.length;
      }
      getContent() {
        return this.arr;
      }
      isCountable() {
        return !0;
      }
      copy() {
        return new t(this.arr);
      }
      splice(e) {
        let n = new t(this.arr.slice(e));
        return ((this.arr = this.arr.slice(0, e)), n);
      }
      mergeWith(e) {
        return ((this.arr = this.arr.concat(e.arr)), !0);
      }
      integrate(e, n) {}
      delete(e) {}
      gc(e) {}
      write(e, n) {
        let r = this.arr.length;
        e.writeLen(r - n);
        for (let o = n; o < r; o++) {
          let i = this.arr[o];
          e.writeString(i === void 0 ? 'undefined' : JSON.stringify(i));
        }
      }
      getRef() {
        return 2;
      }
    },
    xA = (t) => {
      let e = t.readLen(),
        n = [];
      for (let r = 0; r < e; r++) {
        let o = t.readString();
        o === 'undefined' ? n.push(void 0) : n.push(JSON.parse(o));
      }
      return new Ff(n);
    },
    kA = Ti('node_env') === 'development',
    go = class t {
      constructor(e) {
        ((this.arr = e), kA && sf(e));
      }
      getLength() {
        return this.arr.length;
      }
      getContent() {
        return this.arr;
      }
      isCountable() {
        return !0;
      }
      copy() {
        return new t(this.arr);
      }
      splice(e) {
        let n = new t(this.arr.slice(e));
        return ((this.arr = this.arr.slice(0, e)), n);
      }
      mergeWith(e) {
        return ((this.arr = this.arr.concat(e.arr)), !0);
      }
      integrate(e, n) {}
      delete(e) {}
      gc(e) {}
      write(e, n) {
        let r = this.arr.length;
        e.writeLen(r - n);
        for (let o = n; o < r; o++) {
          let i = this.arr[o];
          e.writeAny(i);
        }
      }
      getRef() {
        return 8;
      }
    },
    SA = (t) => {
      let e = t.readLen(),
        n = [];
      for (let r = 0; r < e; r++) n.push(t.readAny());
      return new go(n);
    },
    xt = class t {
      constructor(e) {
        this.str = e;
      }
      getLength() {
        return this.str.length;
      }
      getContent() {
        return this.str.split('');
      }
      isCountable() {
        return !0;
      }
      copy() {
        return new t(this.str);
      }
      splice(e) {
        let n = new t(this.str.slice(e));
        this.str = this.str.slice(0, e);
        let r = this.str.charCodeAt(e - 1);
        return (
          r >= 55296 &&
            r <= 56319 &&
            ((this.str = this.str.slice(0, e - 1) + '\uFFFD'), (n.str = '\uFFFD' + n.str.slice(1))),
          n
        );
      }
      mergeWith(e) {
        return ((this.str += e.str), !0);
      }
      integrate(e, n) {}
      delete(e) {}
      gc(e) {}
      write(e, n) {
        e.writeString(n === 0 ? this.str : this.str.slice(n));
      }
      getRef() {
        return 4;
      }
    },
    CA = (t) => new xt(t.readString()),
    MA = [oA, iA, cA, uA, dA, fA, hA],
    TA = 0,
    vA = 1,
    EA = 2,
    AA = 3,
    NA = 4,
    IA = 5,
    OA = 6,
    gt = class t {
      constructor(e) {
        this.type = e;
      }
      getLength() {
        return 1;
      }
      getContent() {
        return [this.type];
      }
      isCountable() {
        return !0;
      }
      copy() {
        return new t(this.type._copy());
      }
      splice(e) {
        throw Fe();
      }
      mergeWith(e) {
        return !1;
      }
      integrate(e, n) {
        this.type._integrate(e.doc, n);
      }
      delete(e) {
        let n = this.type._start;
        for (; n !== null; )
          (n.deleted
            ? n.id.clock < (e.beforeState.get(n.id.client) || 0) && e._mergeStructs.push(n)
            : n.delete(e),
            (n = n.right));
        (this.type._map.forEach((r) => {
          r.deleted
            ? r.id.clock < (e.beforeState.get(r.id.client) || 0) && e._mergeStructs.push(r)
            : r.delete(e);
        }),
          e.changed.delete(this.type));
      }
      gc(e) {
        let n = this.type._start;
        for (; n !== null; ) (n.gc(e, !0), (n = n.right));
        ((this.type._start = null),
          this.type._map.forEach((r) => {
            for (; r !== null; ) (r.gc(e, !0), (r = r.left));
          }),
          (this.type._map = new Map()));
      }
      write(e, n) {
        this.type._write(e);
      }
      getRef() {
        return 7;
      }
    },
    DA = (t) => new gt(MA[t.readTypeRef()](t)),
    Vf = (t, e) => {
      let n = e,
        r = 0,
        o;
      do
        (r > 0 && (n = $(n.client, n.clock + r)),
          (o = uo(t, n)),
          (r = n.clock - o.id.clock),
          (n = o.redone));
      while (n !== null && o instanceof G);
      return { item: o, diff: r };
    },
    eh = (t, e) => {
      for (; t !== null && t.keep !== e; ) ((t.keep = e), (t = t.parent._item));
    },
    $a = (t, e, n) => {
      let { client: r, clock: o } = e.id,
        i = new G(
          $(r, o + n),
          e,
          $(r, o + n - 1),
          e.right,
          e.rightOrigin,
          e.parent,
          e.parentSub,
          e.content.splice(n)
        );
      return (
        e.deleted && i.markDeleted(),
        e.keep && (i.keep = !0),
        e.redone !== null && (i.redone = $(e.redone.client, e.redone.clock + n)),
        (e.right = i),
        i.right !== null && (i.right.left = i),
        t._mergeStructs.push(i),
        i.parentSub !== null && i.right === null && i.parent._map.set(i.parentSub, i),
        (e.length = n),
        i
      );
    },
    Ab = (t, e) => hi(t, (n) => Sr(n.deletions, e)),
    tw = (t, e, n, r, o, i) => {
      let s = t.doc,
        l = s.store,
        a = s.clientID,
        c = e.redone;
      if (c !== null) return Xe(t, c);
      let d = e.parent._item,
        u = null,
        f;
      if (d !== null && d.deleted === !0) {
        if (d.redone === null && (!n.has(d) || tw(t, d, n, r, o, i) === null)) return null;
        for (; d.redone !== null; ) d = Xe(t, d.redone);
      }
      let h = d === null ? e.parent : d.content.type;
      if (e.parentSub === null) {
        for (u = e.left, f = e; u !== null; ) {
          let y = u;
          for (; y !== null && y.parent._item !== d; )
            y = y.redone === null ? null : Xe(t, y.redone);
          if (y !== null && y.parent._item === d) {
            u = y;
            break;
          }
          u = u.left;
        }
        for (; f !== null; ) {
          let y = f;
          for (; y !== null && y.parent._item !== d; )
            y = y.redone === null ? null : Xe(t, y.redone);
          if (y !== null && y.parent._item === d) {
            f = y;
            break;
          }
          f = f.right;
        }
      } else if (((f = null), e.right && !o)) {
        for (
          u = e;
          u !== null &&
          u.right !== null &&
          (u.right.redone ||
            Sr(r, u.right.id) ||
            Ab(i.undoStack, u.right.id) ||
            Ab(i.redoStack, u.right.id));
        )
          for (u = u.right; u.redone; ) u = Xe(t, u.redone);
        if (u && u.right !== null) return null;
      } else u = h._map.get(e.parentSub) || null;
      let p = se(l, a),
        m = $(a, p),
        g = new G(m, u, u && u.lastId, f, f && f.id, h, e.parentSub, e.content.copy());
      return ((e.redone = m), eh(g, !0), g.integrate(t, 0), g);
    },
    G = class t extends Wi {
      constructor(e, n, r, o, i, s, l, a) {
        (super(e, a.getLength()),
          (this.origin = r),
          (this.left = n),
          (this.right = o),
          (this.rightOrigin = i),
          (this.parent = s),
          (this.parentSub = l),
          (this.redone = null),
          (this.content = a),
          (this.info = this.content.isCountable() ? 2 : 0));
      }
      set marker(e) {
        (this.info & 8) > 0 !== e && (this.info ^= 8);
      }
      get marker() {
        return (this.info & 8) > 0;
      }
      get keep() {
        return (this.info & 1) > 0;
      }
      set keep(e) {
        this.keep !== e && (this.info ^= 1);
      }
      get countable() {
        return (this.info & 2) > 0;
      }
      get deleted() {
        return (this.info & 4) > 0;
      }
      set deleted(e) {
        this.deleted !== e && (this.info ^= 4);
      }
      markDeleted() {
        this.info |= 4;
      }
      getMissing(e, n) {
        if (
          this.origin &&
          this.origin.client !== this.id.client &&
          this.origin.clock >= se(n, this.origin.client)
        )
          return this.origin.client;
        if (
          this.rightOrigin &&
          this.rightOrigin.client !== this.id.client &&
          this.rightOrigin.clock >= se(n, this.rightOrigin.client)
        )
          return this.rightOrigin.client;
        if (
          this.parent &&
          this.parent.constructor === Dn &&
          this.id.client !== this.parent.client &&
          this.parent.clock >= se(n, this.parent.client)
        )
          return this.parent.client;
        if (
          (this.origin && ((this.left = wb(e, n, this.origin)), (this.origin = this.left.lastId)),
          this.rightOrigin &&
            ((this.right = Xe(e, this.rightOrigin)), (this.rightOrigin = this.right.id)),
          (this.left && this.left.constructor === Qe) ||
            (this.right && this.right.constructor === Qe))
        )
          this.parent = null;
        else if (!this.parent)
          this.left && this.left.constructor === t
            ? ((this.parent = this.left.parent), (this.parentSub = this.left.parentSub))
            : this.right &&
              this.right.constructor === t &&
              ((this.parent = this.right.parent), (this.parentSub = this.right.parentSub));
        else if (this.parent.constructor === Dn) {
          let r = uo(n, this.parent);
          r.constructor === Qe ? (this.parent = null) : (this.parent = r.content.type);
        }
        return null;
      }
      integrate(e, n) {
        if (
          (n > 0 &&
            ((this.id.clock += n),
            (this.left = wb(e, e.doc.store, $(this.id.client, this.id.clock - 1))),
            (this.origin = this.left.lastId),
            (this.content = this.content.splice(n)),
            (this.length -= n)),
          this.parent)
        ) {
          if (
            (!this.left && (!this.right || this.right.left !== null)) ||
            (this.left && this.left.right !== this.right)
          ) {
            let r = this.left,
              o;
            if (r !== null) o = r.right;
            else if (this.parentSub !== null)
              for (
                o = this.parent._map.get(this.parentSub) || null;
                o !== null && o.left !== null;
              )
                o = o.left;
            else o = this.parent._start;
            let i = new Set(),
              s = new Set();
            for (; o !== null && o !== this.right; ) {
              if ((s.add(o), i.add(o), Sa(this.origin, o.origin))) {
                if (o.id.client < this.id.client) ((r = o), i.clear());
                else if (Sa(this.rightOrigin, o.rightOrigin)) break;
              } else if (o.origin !== null && s.has(uo(e.doc.store, o.origin)))
                i.has(uo(e.doc.store, o.origin)) || ((r = o), i.clear());
              else break;
              o = o.right;
            }
            this.left = r;
          }
          if (this.left !== null) {
            let r = this.left.right;
            ((this.right = r), (this.left.right = this));
          } else {
            let r;
            if (this.parentSub !== null)
              for (
                r = this.parent._map.get(this.parentSub) || null;
                r !== null && r.left !== null;
              )
                r = r.left;
            else ((r = this.parent._start), (this.parent._start = this));
            this.right = r;
          }
          (this.right !== null
            ? (this.right.left = this)
            : this.parentSub !== null &&
              (this.parent._map.set(this.parentSub, this),
              this.left !== null && this.left.delete(e)),
            this.parentSub === null &&
              this.countable &&
              !this.deleted &&
              (this.parent._length += this.length),
            Pb(e.doc.store, this),
            this.content.integrate(e, this),
            kb(e, this.parent, this.parentSub),
            ((this.parent._item !== null && this.parent._item.deleted) ||
              (this.parentSub !== null && this.right !== null)) &&
              this.delete(e));
        } else new Qe(this.id, this.length).integrate(e, 0);
      }
      get next() {
        let e = this.right;
        for (; e !== null && e.deleted; ) e = e.right;
        return e;
      }
      get prev() {
        let e = this.left;
        for (; e !== null && e.deleted; ) e = e.left;
        return e;
      }
      get lastId() {
        return this.length === 1 ? this.id : $(this.id.client, this.id.clock + this.length - 1);
      }
      mergeWith(e) {
        if (
          this.constructor === e.constructor &&
          Sa(e.origin, this.lastId) &&
          this.right === e &&
          Sa(this.rightOrigin, e.rightOrigin) &&
          this.id.client === e.id.client &&
          this.id.clock + this.length === e.id.clock &&
          this.deleted === e.deleted &&
          this.redone === null &&
          e.redone === null &&
          this.content.constructor === e.content.constructor &&
          this.content.mergeWith(e.content)
        ) {
          let n = this.parent._searchMarker;
          return (
            n &&
              n.forEach((r) => {
                r.p === e &&
                  ((r.p = this), !this.deleted && this.countable && (r.index -= this.length));
              }),
            e.keep && (this.keep = !0),
            (this.right = e.right),
            this.right !== null && (this.right.left = this),
            (this.length += e.length),
            !0
          );
        }
        return !1;
      }
      delete(e) {
        if (!this.deleted) {
          let n = this.parent;
          (this.countable && this.parentSub === null && (n._length -= this.length),
            this.markDeleted(),
            Bi(e.deleteSet, this.id.client, this.id.clock, this.length),
            kb(e, n, this.parentSub),
            this.content.delete(e));
        }
      }
      gc(e, n) {
        if (!this.deleted) throw me();
        (this.content.gc(e),
          n ? VE(e, this, new Qe(this.id, this.length)) : (this.content = new Ba(this.length)));
      }
      write(e, n) {
        let r = n > 0 ? $(this.id.client, this.id.clock + n - 1) : this.origin,
          o = this.rightOrigin,
          i = this.parentSub,
          s =
            (this.content.getRef() & 31) |
            (r === null ? 0 : 128) |
            (o === null ? 0 : 64) |
            (i === null ? 0 : 32);
        if (
          (e.writeInfo(s),
          r !== null && e.writeLeftID(r),
          o !== null && e.writeRightID(o),
          r === null && o === null)
        ) {
          let l = this.parent;
          if (l._item !== void 0) {
            let a = l._item;
            if (a === null) {
              let c = xo(l);
              (e.writeParentInfo(!0), e.writeString(c));
            } else (e.writeParentInfo(!1), e.writeLeftID(a.id));
          } else
            l.constructor === String
              ? (e.writeParentInfo(!0), e.writeString(l))
              : l.constructor === Dn
                ? (e.writeParentInfo(!1), e.writeLeftID(l))
                : me();
          i !== null && e.writeString(i);
        }
        this.content.write(e, n);
      }
    },
    nw = (t, e) => RA[e & 31](t),
    RA = [
      () => {
        me();
      },
      gA,
      xA,
      mA,
      CA,
      bA,
      wA,
      DA,
      SA,
      yA,
      () => {
        me();
      },
    ],
    LA = 10,
    Ze = class extends Wi {
      get deleted() {
        return !0;
      }
      delete() {}
      mergeWith(e) {
        return this.constructor !== e.constructor ? !1 : ((this.length += e.length), !0);
      }
      integrate(e, n) {
        me();
      }
      write(e, n) {
        (e.writeInfo(LA), F(e.restEncoder, this.length - n));
      }
      getMissing(e, n) {
        return null;
      }
    },
    rw =
      typeof globalThis < 'u'
        ? globalThis
        : typeof window < 'u'
          ? window
          : typeof global < 'u'
            ? global
            : {},
    ow = '__ $YJS$ __';
  rw[ow] === !0 &&
    console.error(
      'Yjs was already imported. This breaks constructor checks and will lead to issues! - https://github.com/yjs/yjs/issues/438'
    );
  rw[ow] = !0;
  var iw = () => {
    let t = !0;
    return (e, n) => {
      if (t) {
        t = !1;
        try {
          e();
        } finally {
          t = !0;
        }
      } else n !== void 0 && n();
    };
  };
  var PA = /[\uD800-\uDBFF]/,
    _A = /[\uDC00-\uDFFF]/,
    BA = (t, e) => {
      let n = 0,
        r = 0;
      for (; n < t.length && n < e.length && t[n] === e[n]; ) n++;
      for (
        n > 0 && PA.test(t[n - 1]) && n--;
        r + n < t.length && r + n < e.length && t[t.length - r - 1] === e[e.length - r - 1];
      )
        r++;
      return (
        r > 0 && _A.test(t[t.length - r]) && r--,
        { index: n, remove: t.length - n - r, insert: e.slice(n, e.length - r) }
      );
    },
    sw = BA;
  var $t = (t, e) => (t >>> e) | (t << (32 - e)),
    $A = (t) => $t(t, 2) ^ $t(t, 13) ^ $t(t, 22),
    zA = (t) => $t(t, 6) ^ $t(t, 11) ^ $t(t, 25),
    UA = (t) => $t(t, 7) ^ $t(t, 18) ^ (t >>> 3),
    HA = (t) => $t(t, 17) ^ $t(t, 19) ^ (t >>> 10),
    FA = new Uint32Array([
      1116352408, 1899447441, 3049323471, 3921009573, 961987163, 1508970993, 2453635748, 2870763221,
      3624381080, 310598401, 607225278, 1426881987, 1925078388, 2162078206, 2614888103, 3248222580,
      3835390401, 4022224774, 264347078, 604807628, 770255983, 1249150122, 1555081692, 1996064986,
      2554220882, 2821834349, 2952996808, 3210313671, 3336571891, 3584528711, 113926993, 338241895,
      666307205, 773529912, 1294757372, 1396182291, 1695183700, 1986661051, 2177026350, 2456956037,
      2730485921, 2820302411, 3259730800, 3345764771, 3516065817, 3600352804, 4094571909, 275423344,
      430227734, 506948616, 659060556, 883997877, 958139571, 1322822218, 1537002063, 1747873779,
      1955562222, 2024104815, 2227730452, 2361852424, 2428436474, 2756734187, 3204031479,
      3329325298,
    ]),
    VA = new Uint32Array([
      1779033703, 3144134277, 1013904242, 2773480762, 1359893119, 2600822924, 528734635, 1541459225,
    ]),
    nh = class {
      constructor() {
        let e = new ArrayBuffer(320);
        ((this._H = new Uint32Array(e, 0, 8)),
          this._H.set(VA),
          (this._W = new Uint32Array(e, 64, 64)));
      }
      _updateHash() {
        let e = this._H,
          n = this._W;
        for (let u = 16; u < 64; u++) n[u] = HA(n[u - 2]) + n[u - 7] + UA(n[u - 15]) + n[u - 16];
        let r = e[0],
          o = e[1],
          i = e[2],
          s = e[3],
          l = e[4],
          a = e[5],
          c = e[6],
          d = e[7];
        for (let u = 0, f, h; u < 64; u++)
          ((f = (d + zA(l) + ((l & a) ^ (~l & c)) + FA[u] + n[u]) >>> 0),
            (h = ($A(r) + ((r & o) ^ (r & i) ^ (o & i))) >>> 0),
            (d = c),
            (c = a),
            (a = l),
            (l = (s + f) >>> 0),
            (s = i),
            (i = o),
            (o = r),
            (r = (f + h) >>> 0));
        ((e[0] += r),
          (e[1] += o),
          (e[2] += i),
          (e[3] += s),
          (e[4] += l),
          (e[5] += a),
          (e[6] += c),
          (e[7] += d));
      }
      digest(e) {
        let n = 0;
        for (; n + 56 <= e.length; ) {
          let s = 0;
          for (; s < 16 && n + 3 < e.length; s++)
            this._W[s] = (e[n++] << 24) | (e[n++] << 16) | (e[n++] << 8) | e[n++];
          if (n % 64 !== 0) {
            for (this._W.fill(0, s, 16); n < e.length; )
              ((this._W[s] |= e[n] << ((3 - (n % 4)) * 8)), n++);
            this._W[s] |= 128 << ((3 - (n % 4)) * 8);
          }
          this._updateHash();
        }
        let r = n % 64 !== 0;
        this._W.fill(0, 0, 16);
        let o = 0;
        for (; n < e.length; o++)
          for (let s = 3; s >= 0 && n < e.length; s--) this._W[o] |= e[n++] << (s * 8);
        (r || (this._W[o - (n % 4 === 0 ? 0 : 1)] |= 128 << ((3 - (n % 4)) * 8)),
          (this._W[14] = e.byteLength / 536870912),
          (this._W[15] = e.byteLength * 8),
          this._updateHash());
        let i = new Uint8Array(32);
        for (let s = 0; s < this._H.length; s++)
          for (let l = 0; l < 4; l++) i[s * 4 + l] = this._H[s] >>> ((3 - l) * 8);
        return i;
      }
    },
    lw = (t) => new nh().digest(t);
  var te = new I('y-sync'),
    zt = new I('y-undo'),
    Y_ = new I('yjs-cursor'),
    jA = (t) => {
      for (let n = 6; n < t.length; n++) t[n % 6] = t[n % 6] ^ t[n];
      return t.slice(0, 6);
    },
    KA = (t) => V0(jA(lw(j0(t))));
  var Ka = (t, e) =>
      e === void 0
        ? !t.deleted
        : e.sv.has(t.id.client) && e.sv.get(t.id.client) > t.id.clock && !Sr(e.ds, t.id),
    qA = [{ light: '#ecd44433', dark: '#ecd444' }],
    YA = (t, e, n) => {
      if (!t.has(n)) {
        if (t.size < e.length) {
          let r = wt();
          (t.forEach((o) => r.add(o)), (e = e.filter((o) => !r.has(o))));
        }
        t.set(n, A0(e));
      }
      return t.get(n);
    },
    dw = (
      t,
      {
        colors: e = qA,
        colorMapping: n = new Map(),
        permanentUserData: r = null,
        onFirstRender: o = () => {},
        mapping: i,
      } = {}
    ) => {
      let s = !1,
        l = new oh(t, i),
        a = new E({
          props: {
            editable: (c) => {
              let d = te.getState(c);
              return d.snapshot == null && d.prevSnapshot == null;
            },
          },
          key: te,
          state: {
            init: (c, d) => ({
              type: t,
              doc: t.doc,
              binding: l,
              snapshot: null,
              prevSnapshot: null,
              isChangeOrigin: !1,
              isUndoRedoOperation: !1,
              addToHistory: !0,
              colors: e,
              colorMapping: n,
              permanentUserData: r,
            }),
            apply: (c, d) => {
              let u = c.getMeta(te);
              if (u !== void 0) {
                d = Object.assign({}, d);
                for (let f in u) d[f] = u[f];
              }
              return (
                (d.addToHistory = c.getMeta('addToHistory') !== !1),
                (d.isChangeOrigin = u !== void 0 && !!u.isChangeOrigin),
                (d.isUndoRedoOperation =
                  u !== void 0 && !!u.isChangeOrigin && !!u.isUndoRedoOperation),
                l.prosemirrorView !== null &&
                  u !== void 0 &&
                  (u.snapshot != null || u.prevSnapshot != null) &&
                  xf(0, () => {
                    l.prosemirrorView != null &&
                      (u.restore == null
                        ? l._renderSnapshot(u.snapshot, u.prevSnapshot, d)
                        : (l._renderSnapshot(u.snapshot, u.snapshot, d),
                          delete d.restore,
                          delete d.snapshot,
                          delete d.prevSnapshot,
                          l.mux(() => {
                            l._prosemirrorChanged(l.prosemirrorView.state.doc);
                          })));
                  }),
                d
              );
            },
          },
          view: (c) => (
            l.initView(c),
            i == null && l._forceRerender(),
            o(),
            {
              update: () => {
                let d = a.getState(c.state);
                if (
                  d.snapshot == null &&
                  d.prevSnapshot == null &&
                  (s ||
                    c.state.doc.content.findDiffStart(c.state.doc.type.createAndFill().content) !==
                      null)
                ) {
                  if (((s = !0), d.addToHistory === !1 && !d.isChangeOrigin)) {
                    let u = zt.getState(c.state),
                      f = u && u.undoManager;
                    f && f.stopCapturing();
                  }
                  l.mux(() => {
                    d.doc.transact((u) => {
                      (u.meta.set('addToHistory', d.addToHistory),
                        l._prosemirrorChanged(c.state.doc));
                    }, te);
                  });
                }
              },
              destroy: () => {
                l.destroy();
              },
            }
          ),
        });
      return a;
    },
    JA = (t, e, n) => {
      if (e !== null && e.anchor !== null && e.head !== null)
        if (e.type === 'all') t.setSelection(new Se(t.doc));
        else if (e.type === 'node') {
          let r = Ji(n.doc, n.type, e.anchor, n.mapping);
          t.setSelection(GA(t, r));
        } else {
          let r = Ji(n.doc, n.type, e.anchor, n.mapping),
            o = Ji(n.doc, n.type, e.head, n.mapping);
          r !== null && o !== null && t.setSelection(T.between(t.doc.resolve(r), t.doc.resolve(o)));
        }
    },
    GA = (t, e) => {
      let n = t.doc.resolve(e);
      return n.nodeAfter ? N.create(t.doc, e) : T.near(n);
    },
    rh = (t, e) => ({
      type: e.selection.jsonID,
      anchor: Ya(e.selection.anchor, t.type, t.mapping),
      head: Ya(e.selection.head, t.type, t.mapping),
    }),
    oh = class {
      constructor(e, n = new Map()) {
        ((this.type = e),
          (this.prosemirrorView = null),
          (this.mux = iw()),
          (this.mapping = n),
          (this.isOMark = new Map()),
          (this._observeFunction = this._typeChanged.bind(this)),
          (this.doc = e.doc),
          (this.beforeTransactionSelection = null),
          (this.beforeAllTransactions = () => {
            this.beforeTransactionSelection === null &&
              this.prosemirrorView != null &&
              (this.beforeTransactionSelection = rh(this, this.prosemirrorView.state));
          }),
          (this.afterAllTransactions = () => {
            this.beforeTransactionSelection = null;
          }),
          (this._domSelectionInView = null));
      }
      get _tr() {
        return this.prosemirrorView.state.tr.setMeta('addToHistory', !1);
      }
      _isLocalCursorInView() {
        return this.prosemirrorView.hasFocus()
          ? (vi &&
              this._domSelectionInView === null &&
              (xf(0, () => {
                this._domSelectionInView = null;
              }),
              (this._domSelectionInView = this._isDomSelectionInView())),
            this._domSelectionInView)
          : !1;
      }
      _isDomSelectionInView() {
        let e = this.prosemirrorView._root.getSelection();
        if (e == null || e.anchorNode == null) return !1;
        let n = this.prosemirrorView._root.createRange();
        (n.setStart(e.anchorNode, e.anchorOffset),
          n.setEnd(e.focusNode, e.focusOffset),
          n.getClientRects().length === 0 &&
            n.startContainer &&
            n.collapsed &&
            n.selectNodeContents(n.startContainer));
        let o = n.getBoundingClientRect(),
          i = sn.documentElement;
        return (
          o.bottom >= 0 &&
          o.right >= 0 &&
          o.left <= (window.innerWidth || i.clientWidth || 0) &&
          o.top <= (window.innerHeight || i.clientHeight || 0)
        );
      }
      renderSnapshot(e, n) {
        (n || (n = Ha(za(), new Map())),
          this.prosemirrorView.dispatch(this._tr.setMeta(te, { snapshot: e, prevSnapshot: n })));
      }
      unrenderSnapshot() {
        (this.mapping.clear(),
          this.mux(() => {
            let e = this.type
                .toArray()
                .map((r) => ja(r, this.prosemirrorView.state.schema, this))
                .filter((r) => r !== null),
              n = this._tr.replace(
                0,
                this.prosemirrorView.state.doc.content.size,
                new C(w.from(e), 0, 0)
              );
            (n.setMeta(te, { snapshot: null, prevSnapshot: null }),
              this.prosemirrorView.dispatch(n));
          }));
      }
      _forceRerender() {
        (this.mapping.clear(),
          this.mux(() => {
            let e =
                this.beforeTransactionSelection !== null
                  ? null
                  : this.prosemirrorView.state.selection,
              n = this.type
                .toArray()
                .map((o) => ja(o, this.prosemirrorView.state.schema, this))
                .filter((o) => o !== null),
              r = this._tr.replace(
                0,
                this.prosemirrorView.state.doc.content.size,
                new C(w.from(n), 0, 0)
              );
            if (e) {
              let o = on(ht(e.anchor, 0), r.doc.content.size),
                i = on(ht(e.head, 0), r.doc.content.size);
              r.setSelection(T.create(r.doc, o, i));
            }
            this.prosemirrorView.dispatch(r.setMeta(te, { isChangeOrigin: !0, binding: this }));
          }));
      }
      _renderSnapshot(e, n, r) {
        let o = this.doc,
          i = this.type;
        if ((e || (e = Fa(this.doc)), e instanceof Uint8Array || n instanceof Uint8Array))
          if (
            ((!(e instanceof Uint8Array) || !(n instanceof Uint8Array)) && me(),
            (o = new Bt({ gc: !1 })),
            qi(o, n),
            (n = Fa(o)),
            qi(o, e),
            (e = Fa(o)),
            i._item === null)
          ) {
            let s = Array.from(this.doc.share.keys()).find(
              (l) => this.doc.share.get(l) === this.type
            );
            i = o.getXmlFragment(s);
          } else {
            let s = o.store.clients.get(i._item.id.client) ?? [],
              l = mt(s, i._item.id.clock);
            i = s[l].content.type;
          }
        (this.mapping.clear(),
          this.mux(() => {
            o.transact((s) => {
              let l = r.permanentUserData;
              l &&
                l.dss.forEach((u) => {
                  ln(s, u, (f) => {});
                });
              let a = (u, f) => {
                  let h = u === 'added' ? l.getUserByClientId(f.client) : l.getUserByDeletedId(f);
                  return { user: h, type: u, color: YA(r.colorMapping, r.colors, h) };
                },
                c = Xf(i, new ho(n.ds, e.sv))
                  .map((u) =>
                    !u._item.deleted || Ka(u._item, e) || Ka(u._item, n)
                      ? ja(
                          u,
                          this.prosemirrorView.state.schema,
                          { mapping: new Map(), isOMark: new Map() },
                          e,
                          n,
                          a
                        )
                      : null
                  )
                  .filter((u) => u !== null),
                d = this._tr.replace(
                  0,
                  this.prosemirrorView.state.doc.content.size,
                  new C(w.from(c), 0, 0)
                );
              this.prosemirrorView.dispatch(d.setMeta(te, { isChangeOrigin: !0 }));
            }, te);
          }));
      }
      _typeChanged(e, n) {
        if (this.prosemirrorView == null) return;
        let r = te.getState(this.prosemirrorView.state);
        if (e.length === 0 || r.snapshot != null || r.prevSnapshot != null) {
          this.renderSnapshot(r.snapshot, r.prevSnapshot);
          return;
        }
        this.mux(() => {
          let o = (l, a) => this.mapping.delete(a);
          (ln(n, n.deleteSet, (l) => {
            if (l.constructor === G) {
              let a = l.content.type;
              a && this.mapping.delete(a);
            }
          }),
            n.changed.forEach(o),
            n.changedParentTypes.forEach(o));
          let i = this.type
              .toArray()
              .map((l) => uw(l, this.prosemirrorView.state.schema, this))
              .filter((l) => l !== null),
            s = this._tr.replace(
              0,
              this.prosemirrorView.state.doc.content.size,
              new C(w.from(i), 0, 0)
            );
          (JA(s, this.beforeTransactionSelection, this),
            (s = s.setMeta(te, {
              isChangeOrigin: !0,
              isUndoRedoOperation: n.origin instanceof po,
            })),
            this.beforeTransactionSelection !== null &&
              this._isLocalCursorInView() &&
              s.scrollIntoView(),
            this.prosemirrorView.dispatch(s));
        });
      }
      _prosemirrorChanged(e) {
        this.doc.transact(() => {
          (sh(this.doc, this.type, e, this),
            (this.beforeTransactionSelection = rh(this, this.prosemirrorView.state)));
        }, te);
      }
      initView(e) {
        (this.prosemirrorView != null && this.destroy(),
          (this.prosemirrorView = e),
          this.doc.on('beforeAllTransactions', this.beforeAllTransactions),
          this.doc.on('afterAllTransactions', this.afterAllTransactions),
          this.type.observeDeep(this._observeFunction));
      }
      destroy() {
        this.prosemirrorView != null &&
          ((this.prosemirrorView = null),
          this.type.unobserveDeep(this._observeFunction),
          this.doc.off('beforeAllTransactions', this.beforeAllTransactions),
          this.doc.off('afterAllTransactions', this.afterAllTransactions));
      }
    },
    uw = (t, e, n, r, o, i) => {
      let s = n.mapping.get(t);
      if (s === void 0) {
        if (t instanceof fe) return ja(t, e, n, r, o, i);
        throw Fe();
      }
      return s;
    },
    ja = (t, e, n, r, o, i) => {
      let s = [],
        l = (a) => {
          if (a instanceof fe) {
            let c = uw(a, e, n, r, o, i);
            c !== null && s.push(c);
          } else {
            let c = a._item.right?.content?.type;
            c instanceof cn &&
              !c._item.deleted &&
              c._item.id.client === c.doc.clientID &&
              (a.applyDelta([{ retain: a.length }, ...c.toDelta()]),
              c.doc.transact((u) => {
                c._item.delete(u);
              }));
            let d = XA(a, e, n, r, o, i);
            d !== null &&
              d.forEach((u) => {
                u !== null && s.push(u);
              });
          }
        };
      r === void 0 || o === void 0 ? t.toArray().forEach(l) : Xf(t, new ho(o.ds, r.sv)).forEach(l);
      try {
        let a = t.getAttributes(r);
        r !== void 0 &&
          (Ka(t._item, r)
            ? Ka(t._item, o) || (a.ychange = i ? i('added', t._item.id) : { type: 'added' })
            : (a.ychange = i ? i('removed', t._item.id) : { type: 'removed' }));
        let c = e.node(t.nodeName, a, s);
        return (n.mapping.set(t, c), c);
      } catch {
        return (
          t.doc.transact((c) => {
            t._item.delete(c);
          }, te),
          n.mapping.delete(t),
          null
        );
      }
    },
    XA = (t, e, n, r, o, i) => {
      let s = [],
        l = t.toDelta(r, o, i);
      try {
        for (let a = 0; a < l.length; a++) {
          let c = l[a];
          s.push(e.text(c.insert, rN(c.attributes, e)));
        }
      } catch {
        return (
          t.doc.transact((c) => {
            t._item.delete(c);
          }, te),
          null
        );
      }
      return s;
    },
    QA = (t, e) => {
      let n = new Ee(),
        r = t.map((o) => ({ insert: o.text, attributes: hw(o.marks, e) }));
      return (n.applyDelta(r), e.mapping.set(n, t), n);
    },
    ZA = (t, e) => {
      let n = new fe(t.type.name);
      for (let r in t.attrs) {
        let o = t.attrs[r];
        o !== null && r !== 'ychange' && n.setAttribute(r, o);
      }
      return (
        n.insert(
          0,
          Ja(t).map((r) => ih(r, e))
        ),
        e.mapping.set(n, t),
        n
      );
    },
    ih = (t, e) => (t instanceof Array ? QA(t, e) : ZA(t, e)),
    aw = (t) => typeof t == 'object' && t !== null,
    ah = (t, e) => {
      let n = Object.keys(t).filter((o) => t[o] !== null),
        r = n.length === Object.keys(e).filter((o) => e[o] !== null).length;
      for (let o = 0; o < n.length && r; o++) {
        let i = n[o],
          s = t[i],
          l = e[i];
        r = i === 'ychange' || s === l || (aw(s) && aw(l) && ah(s, l));
      }
      return r;
    },
    Ja = (t) => {
      let e = t.content.content,
        n = [];
      for (let r = 0; r < e.length; r++) {
        let o = e[r];
        if (o.isText) {
          let i = [];
          for (let s = e[r]; r < e.length && s.isText; s = e[++r]) i.push(s);
          (r--, n.push(i));
        } else n.push(o);
      }
      return n;
    },
    fw = (t, e) => {
      let n = t.toDelta();
      return (
        n.length === e.length &&
        n.every(
          (r, o) =>
            r.insert === e[o].text &&
            rf(r.attributes || {}).length === e[o].marks.length &&
            Nn(r.attributes, (i, s) => {
              let l = ch(s),
                a = e[o].marks;
              return a.find((d) => d.type.name === l)
                ? ah(i, a.find((d) => d.type.name === l)?.attrs)
                : !1;
            })
        )
      );
    },
    Gi = (t, e) => {
      if (t instanceof fe && !(e instanceof Array) && lh(t, e)) {
        let n = Ja(e);
        return (
          t._length === n.length &&
          ah(t.getAttributes(), e.attrs) &&
          t.toArray().every((r, o) => Gi(r, n[o]))
        );
      }
      return t instanceof Ee && e instanceof Array && fw(t, e);
    },
    qa = (t, e) =>
      t === e ||
      (t instanceof Array &&
        e instanceof Array &&
        t.length === e.length &&
        t.every((n, r) => e[r] === n)),
    cw = (t, e, n) => {
      let r = t.toArray(),
        o = Ja(e),
        i = o.length,
        s = r.length,
        l = on(s, i),
        a = 0,
        c = 0,
        d = !1;
      for (; a < l; a++) {
        let u = r[a],
          f = o[a];
        if (qa(n.mapping.get(u), f)) d = !0;
        else if (!Gi(u, f)) break;
      }
      for (; a + c < l; c++) {
        let u = r[s - c - 1],
          f = o[i - c - 1];
        if (qa(n.mapping.get(u), f)) d = !0;
        else if (!Gi(u, f)) break;
      }
      return { equalityFactor: a + c, foundMappedChild: d };
    },
    eN = (t) => {
      let e = '',
        n = t._start,
        r = {};
      for (; n !== null; )
        (n.deleted ||
          (n.countable && n.content instanceof xt
            ? (e += n.content.str)
            : n.content instanceof le && (r[n.content.key] = null)),
          (n = n.right));
      return { str: e, nAttrs: r };
    },
    tN = (t, e, n) => {
      n.mapping.set(t, e);
      let { nAttrs: r, str: o } = eN(t),
        i = e.map((c) => ({ insert: c.text, attributes: Object.assign({}, r, hw(c.marks, n)) })),
        { insert: s, remove: l, index: a } = sw(o, i.map((c) => c.insert).join(''));
      (t.delete(a, l),
        t.insert(a, s),
        t.applyDelta(i.map((c) => ({ retain: c.insert.length, attributes: c.attributes }))));
    },
    nN = /(.*)(--[a-zA-Z0-9+/=]{8})$/,
    ch = (t) => nN.exec(t)?.[1] ?? t,
    rN = (t, e) => {
      let n = [];
      for (let r in t) n.push(e.mark(ch(r), t[r]));
      return n;
    },
    hw = (t, e) => {
      let n = {};
      return (
        t.forEach((r) => {
          if (r.type.name !== 'ychange') {
            let o = ft(e.isOMark, r.type, () => !r.type.excludes(r.type));
            n[o ? `${r.type.name}--${KA(r.toJSON())}` : r.type.name] = r.attrs;
          }
        }),
        n
      );
    },
    sh = (t, e, n, r) => {
      if (e instanceof fe && e.nodeName !== n.type.name) throw new Error('node name mismatch!');
      if ((r.mapping.set(e, n), e instanceof fe)) {
        let u = e.getAttributes(),
          f = n.attrs;
        for (let h in f)
          f[h] !== null
            ? u[h] !== f[h] && h !== 'ychange' && e.setAttribute(h, f[h])
            : e.removeAttribute(h);
        for (let h in u) f[h] === void 0 && e.removeAttribute(h);
      }
      let o = Ja(n),
        i = o.length,
        s = e.toArray(),
        l = s.length,
        a = on(i, l),
        c = 0,
        d = 0;
      for (; c < a; c++) {
        let u = s[c],
          f = o[c];
        if (!qa(r.mapping.get(u), f))
          if (Gi(u, f)) r.mapping.set(u, f);
          else break;
      }
      for (; d + c + 1 < a; d++) {
        let u = s[l - d - 1],
          f = o[i - d - 1];
        if (!qa(r.mapping.get(u), f))
          if (Gi(u, f)) r.mapping.set(u, f);
          else break;
      }
      t.transact(() => {
        for (; l - c - d > 0 && i - c - d > 0; ) {
          let f = s[c],
            h = o[c],
            p = s[l - d - 1],
            m = o[i - d - 1];
          if (f instanceof Ee && h instanceof Array) (fw(f, h) || tN(f, h, r), (c += 1));
          else {
            let g = f instanceof fe && lh(f, h),
              y = p instanceof fe && lh(p, m);
            if (g && y) {
              let b = cw(f, h, r),
                x = cw(p, m, r);
              b.foundMappedChild && !x.foundMappedChild
                ? (y = !1)
                : (!b.foundMappedChild && x.foundMappedChild) || b.equalityFactor < x.equalityFactor
                  ? (g = !1)
                  : (y = !1);
            }
            g
              ? (sh(t, f, h, r), (c += 1))
              : y
                ? (sh(t, p, m, r), (d += 1))
                : (r.mapping.delete(e.get(c)), e.delete(c, 1), e.insert(c, [ih(h, r)]), (c += 1));
          }
        }
        let u = l - c - d;
        if (
          (l === 1 && i === 0 && s[0] instanceof Ee
            ? (r.mapping.delete(s[0]), s[0].delete(0, s[0].length))
            : u > 0 && (e.slice(c, c + u).forEach((f) => r.mapping.delete(f)), e.delete(c, u)),
          c + d < i)
        ) {
          let f = [];
          for (let h = c; h < i - d; h++) f.push(ih(o[h], r));
          e.insert(c, f);
        }
      }, te);
    },
    lh = (t, e) => !(e instanceof Array) && t.nodeName === e.type.name;
  var Ya = (t, e, n) => {
      if (t === 0) return Ua(e, 0, -1);
      let r = e._first === null ? null : e._first.content.type;
      for (; r !== null && e !== r; ) {
        if (r instanceof Ee) {
          if (r._length >= t) return Ua(r, t, -1);
          if (((t -= r._length), r._item !== null && r._item.next !== null))
            r = r._item.next.content.type;
          else {
            do ((r = r._item === null ? null : r._item.parent), t--);
            while (r !== e && r !== null && r._item !== null && r._item.next === null);
            r !== null && r !== e && (r = r._item === null ? null : r._item.next.content.type);
          }
        } else {
          let o = (n.get(r) || { nodeSize: 0 }).nodeSize;
          if (r._first !== null && t < o) ((r = r._first.content.type), t--);
          else {
            if (t === 1 && r._length === 0 && o > 1)
              return new wr(
                r._item === null ? null : r._item.id,
                r._item === null ? xo(r) : null,
                null
              );
            if (((t -= o), r._item !== null && r._item.next !== null))
              r = r._item.next.content.type;
            else {
              if (t === 0)
                return (
                  (r = r._item === null ? r : r._item.parent),
                  new wr(
                    r._item === null ? null : r._item.id,
                    r._item === null ? xo(r) : null,
                    null
                  )
                );
              do ((r = r._item.parent), t--);
              while (r !== e && r._item.next === null);
              r !== e && (r = r._item.next.content.type);
            }
          }
        }
        if (r === null) throw me();
        if (t === 0 && r.constructor !== Ee && r !== e) return oN(r._item.parent, r._item);
      }
      return Ua(e, e._length, -1);
    },
    oN = (t, e) => {
      let n = null,
        r = null;
      return (
        t._item === null ? (r = xo(t)) : (n = $(t._item.id.client, t._item.id.clock)),
        new wr(n, r, e.id)
      );
    },
    Ji = (t, e, n, r) => {
      let o = Lb(n, t);
      if (o === null || (o.type !== e && !fo(e, o.type._item))) return null;
      let i = o.type,
        s = 0;
      if (i.constructor === Ee) s = o.index;
      else if (i._item === null || !i._item.deleted) {
        let l = i._first,
          a = 0;
        for (; a < i._length && a < o.index && l !== null; ) {
          if (!l.deleted) {
            let c = l.content.type;
            (a++, c instanceof Ee ? (s += c._length) : (s += r.get(c).nodeSize));
          }
          l = l.right;
        }
        s += 1;
      }
      for (; i !== e && i._item !== null; ) {
        let l = i._item.parent;
        if (l._item === null || !l._item.deleted) {
          s += 1;
          let a = l._first;
          for (; a !== null; ) {
            let c = a.content.type;
            if (c === i) break;
            (a.deleted || (c instanceof Ee ? (s += c._length) : (s += r.get(c).nodeSize)),
              (a = a.right));
          }
        }
        i = l;
      }
      return s - 1;
    };
  function pw(t) {
    let e = t.toArray(),
      n = (r) => {
        let o;
        if (r instanceof Ee)
          o = r.toDelta().map((s) => {
            let l = { type: 'text', text: s.insert };
            return (
              s.attributes &&
                (l.marks = Object.keys(s.attributes).map((a) => {
                  let c = s.attributes[a],
                    u = { type: ch(a) };
                  return (Object.keys(c) && (u.attrs = c), u);
                })),
              l
            );
          });
        else if (r instanceof fe) {
          o = { type: r.nodeName };
          let i = r.getAttributes();
          Object.keys(i).length && (o.attrs = i);
          let s = r.toArray();
          s.length && (o.content = s.map(n).flat());
        } else me();
        return o;
      };
    return { type: 'doc', content: e.map(n) };
  }
  var mw = (t) => {
      let e = zt.getState(t).undoManager;
      if (e != null) return (e.undo(), !0);
    },
    gw = (t) => {
      let e = zt.getState(t).undoManager;
      if (e != null) return (e.redo(), !0);
    },
    iN = new Set(['paragraph']),
    sN = (t, e) =>
      !(t instanceof G) ||
      !(t.content instanceof gt) ||
      !(
        t.content.type instanceof cn ||
        (t.content.type instanceof fe && e.has(t.content.type.nodeName))
      ) ||
      t.content.type._length === 0,
    yw = ({ protectedNodes: t = iN, trackedOrigins: e = [], undoManager: n = null } = {}) =>
      new E({
        key: zt,
        state: {
          init: (r, o) => {
            let i = te.getState(o),
              s =
                n ||
                new po(i.type, {
                  trackedOrigins: new Set([te].concat(e)),
                  deleteFilter: (l) => sN(l, t),
                  captureTransaction: (l) => l.meta.get('addToHistory') !== !1,
                });
            return {
              undoManager: s,
              prevSel: null,
              hasUndoOps: s.undoStack.length > 0,
              hasRedoOps: s.redoStack.length > 0,
            };
          },
          apply: (r, o, i, s) => {
            let l = te.getState(s).binding,
              a = o.undoManager,
              c = a.undoStack.length > 0,
              d = a.redoStack.length > 0;
            return l
              ? { undoManager: a, prevSel: rh(l, i), hasUndoOps: c, hasRedoOps: d }
              : c !== o.hasUndoOps || d !== o.hasRedoOps
                ? Object.assign({}, o, {
                    hasUndoOps: a.undoStack.length > 0,
                    hasRedoOps: a.redoStack.length > 0,
                  })
                : o;
          },
        },
        view: (r) => {
          let o = te.getState(r.state),
            i = zt.getState(r.state).undoManager;
          return (
            i.on('stack-item-added', ({ stackItem: s }) => {
              let l = o.binding;
              l && s.meta.set(l, zt.getState(r.state).prevSel);
            }),
            i.on('stack-item-popped', ({ stackItem: s }) => {
              let l = o.binding;
              l && (l.beforeTransactionSelection = s.meta.get(l) || l.beforeTransactionSelection);
            }),
            {
              destroy: () => {
                i.destroy();
              },
            }
          );
        },
      });
  function lN(t) {
    return !!t.getMeta(te);
  }
  function aN(t, e) {
    let n = te.getState(t);
    return Ji(n.doc, n.type, e, n.binding.mapping) || 0;
  }
  function bw(t, e) {
    let n = te.getState(t);
    return Ya(e, n.type, n.binding.mapping);
  }
  var Ga = class ww extends qs {
    constructor(e, n) {
      (super(e), (this.yRelativePosition = n));
    }
    static fromJSON(e) {
      return new ww(e.position, e.yRelativePosition);
    }
    toJSON() {
      return { position: this.position, yRelativePosition: this.yRelativePosition };
    }
  };
  function cN(t, e) {
    let n = bw(e, t);
    return new Ga(t, n);
  }
  function dN(t, e, n) {
    let r = t instanceof Ga ? t.yRelativePosition : null;
    if (lN(e) && r) {
      let s = aN(n, r);
      return { position: new Ga(s, r), mapResult: null };
    }
    let o = jd(t, e),
      i = o.position.position;
    return { position: new Ga(i, r ?? bw(n, i)), mapResult: o.mapResult };
  }
  var xw = B.create({
    name: 'collaboration',
    priority: 1e3,
    addOptions() {
      return { document: null, field: 'default', fragment: null, provider: null };
    },
    addStorage() {
      return { isDisabled: !1 };
    },
    onCreate() {
      this.editor.extensionManager.extensions.find((t) => t.name === 'undoRedo') &&
        console.warn(
          '[tiptap warn]: "@tiptap/extension-collaboration" comes with its own history support and is not compatible with "@tiptap/extension-undo-redo".'
        );
    },
    onBeforeCreate() {
      ((this.editor.utils.getUpdatedPosition = (t, e) => dN(t, e, this.editor.state)),
        (this.editor.utils.createMappablePosition = (t) => cN(t, this.editor.state)));
    },
    addCommands() {
      return {
        undo:
          () =>
          ({ tr: t, state: e, dispatch: n }) => (
            t.setMeta('preventDispatch', !0),
            zt.getState(e).undoManager.undoStack.length === 0 ? !1 : n ? mw(e) : !0
          ),
        redo:
          () =>
          ({ tr: t, state: e, dispatch: n }) => (
            t.setMeta('preventDispatch', !0),
            zt.getState(e).undoManager.redoStack.length === 0 ? !1 : n ? gw(e) : !0
          ),
      };
    },
    addKeyboardShortcuts() {
      return {
        'Mod-z': () => this.editor.commands.undo(),
        'Mod-y': () => this.editor.commands.redo(),
        'Shift-Mod-z': () => this.editor.commands.redo(),
      };
    },
    addProseMirrorPlugins() {
      var t;
      let e = this.options.fragment
          ? this.options.fragment
          : this.options.document.getXmlFragment(this.options.field),
        n = yw(this.options.yUndoOptions),
        r = n.spec.view;
      n.spec.view = (s) => {
        let { undoManager: l } = zt.getState(s.state);
        l.restore && (l.restore(), (l.restore = () => {}));
        let a = r ? r(s) : void 0;
        return {
          destroy: () => {
            let c = l.trackedOrigins.has(l),
              d = l._observers;
            ((l.restore = () => {
              (c && l.trackedOrigins.add(l),
                l.doc.on('afterTransaction', l.afterTransactionHandler),
                (l._observers = d));
            }),
              a?.destroy && a.destroy());
          },
        };
      };
      let o = { ...this.options.ySyncOptions, onFirstRender: this.options.onFirstRender },
        i = dw(e, o);
      return (
        this.editor.options.enableContentCheck &&
          ((t = e.doc) == null ||
            t.on('beforeTransaction', () => {
              try {
                let s = pw(e);
                if (s.content.length === 0) return;
                this.editor.schema.nodeFromJSON(s).check();
              } catch (s) {
                return (
                  this.editor.emit('contentError', {
                    error: s,
                    editor: this.editor,
                    disableCollaboration: () => {
                      var l;
                      ((l = e.doc) == null || l.destroy(), (this.storage.isDisabled = !0));
                    },
                  }),
                  !1
                );
              }
            })),
        [
          i,
          n,
          this.editor.options.enableContentCheck &&
            new E({
              key: new I('filterInvalidContent'),
              filterTransaction: () => {
                var s;
                return (this.storage.isDisabled !== !1 && ((s = e.doc) == null || s.destroy()), !0);
              },
            }),
        ].filter(Boolean)
      );
    },
  });
  function uN(t) {
    var e;
    let {
        char: n,
        allowSpaces: r,
        allowToIncludeChar: o,
        allowedPrefixes: i,
        startOfLine: s,
        $position: l,
      } = t,
      a = r && !o,
      c = Bg(n),
      d = new RegExp(`\\s${c}$`),
      u = s ? '^' : '',
      f = o ? '' : c,
      h = a
        ? new RegExp(`${u}${c}.*?(?=\\s${f}|$)`, 'gm')
        : new RegExp(`${u}(?:^)?${c}[^\\s${f}]*`, 'gm'),
      p = ((e = l.nodeBefore) === null || e === void 0 ? void 0 : e.isText) && l.nodeBefore.text;
    if (!p) return null;
    let m = l.pos - p.length,
      g = Array.from(p.matchAll(h)).pop();
    if (!g || g.input === void 0 || g.index === void 0) return null;
    let y = g.input.slice(Math.max(0, g.index - 1), g.index),
      b = new RegExp(`^[${i?.join('')}\0]?$`).test(y);
    if (i !== null && !b) return null;
    let x = m + g.index,
      M = x + g[0].length;
    return (
      a && d.test(p.slice(M - 1, M + 1)) && ((g[0] += ' '), (M += 1)),
      x < l.pos && M >= l.pos
        ? { range: { from: x, to: M }, query: g[0].slice(n.length), text: g[0] }
        : null
    );
  }
  var fN = new I('suggestion');
  function dh({
    pluginKey: t = fN,
    editor: e,
    char: n = '@',
    allowSpaces: r = !1,
    allowToIncludeChar: o = !1,
    allowedPrefixes: i = [' '],
    startOfLine: s = !1,
    decorationTag: l = 'span',
    decorationClass: a = 'suggestion',
    command: c = () => null,
    items: d = () => [],
    render: u = () => ({}),
    allow: f = () => !0,
    findSuggestionMatch: h = uN,
  }) {
    let p,
      m = u?.(),
      g = new E({
        key: t,
        view() {
          return {
            update: async (y, b) => {
              var x, M, S, O, v, P, _;
              let V = (x = this.key) === null || x === void 0 ? void 0 : x.getState(b),
                pe = (M = this.key) === null || M === void 0 ? void 0 : M.getState(y.state),
                We = V.active && pe.active && V.range.from !== pe.range.from,
                Ft = !V.active && pe.active,
                $e = V.active && !pe.active,
                ye = !Ft && !$e && V.query !== pe.query,
                rt = Ft || (We && ye),
                kt = ye || We,
                fc = $e || (We && ye);
              if (!rt && !kt && !fc) return;
              let Tr = fc && !rt ? V : pe,
                Eh = y.dom.querySelector(`[data-decoration-id="${Tr.decorationId}"]`);
              ((p = {
                editor: e,
                range: Tr.range,
                query: Tr.query,
                text: Tr.text,
                items: [],
                command: (vo) => c({ editor: e, range: Tr.range, props: vo }),
                decorationNode: Eh,
                clientRect: Eh
                  ? () => {
                      var vo;
                      let { decorationId: Tx } =
                          (vo = this.key) === null || vo === void 0 ? void 0 : vo.getState(e.state),
                        hc = y.dom.querySelector(`[data-decoration-id="${Tx}"]`);
                      return hc?.getBoundingClientRect() || null;
                    }
                  : null,
              }),
                rt && ((S = m?.onBeforeStart) === null || S === void 0 || S.call(m, p)),
                kt && ((O = m?.onBeforeUpdate) === null || O === void 0 || O.call(m, p)),
                (kt || rt) && (p.items = await d({ editor: e, query: Tr.query })),
                fc && ((v = m?.onExit) === null || v === void 0 || v.call(m, p)),
                kt && ((P = m?.onUpdate) === null || P === void 0 || P.call(m, p)),
                rt && ((_ = m?.onStart) === null || _ === void 0 || _.call(m, p)));
            },
            destroy: () => {
              var y;
              p && ((y = m?.onExit) === null || y === void 0 || y.call(m, p));
            },
          };
        },
        state: {
          init() {
            return {
              active: !1,
              range: { from: 0, to: 0 },
              query: null,
              text: null,
              composing: !1,
            };
          },
          apply(y, b, x, M) {
            let { isEditable: S } = e,
              { composing: O } = e.view,
              { selection: v } = y,
              { empty: P, from: _ } = v,
              V = { ...b };
            if (((V.composing = O), S && (P || e.view.composing))) {
              (_ < b.range.from || _ > b.range.to) && !O && !b.composing && (V.active = !1);
              let pe = h({
                  char: n,
                  allowSpaces: r,
                  allowToIncludeChar: o,
                  allowedPrefixes: i,
                  startOfLine: s,
                  $position: v.$from,
                }),
                We = `id_${Math.floor(Math.random() * 4294967295)}`;
              pe && f({ editor: e, state: M, range: pe.range, isActive: b.active })
                ? ((V.active = !0),
                  (V.decorationId = b.decorationId ? b.decorationId : We),
                  (V.range = pe.range),
                  (V.query = pe.query),
                  (V.text = pe.text))
                : (V.active = !1);
            } else V.active = !1;
            return (
              V.active ||
                ((V.decorationId = null),
                (V.range = { from: 0, to: 0 }),
                (V.query = null),
                (V.text = null)),
              V
            );
          },
        },
        props: {
          handleKeyDown(y, b) {
            var x;
            let { active: M, range: S } = g.getState(y.state);
            return (
              (M &&
                ((x = m?.onKeyDown) === null || x === void 0
                  ? void 0
                  : x.call(m, { view: y, event: b, range: S }))) ||
              !1
            );
          },
          decorations(y) {
            let { active: b, range: x, decorationId: M } = g.getState(y);
            return b
              ? W.create(y.doc, [
                  K.inline(x.from, x.to, { nodeName: l, class: a, 'data-decoration-id': M }),
                ])
              : null;
          },
        },
      });
    return g;
  }
  function hN(t) {
    (console.log('[TitleExtractor] ========== Extracting title from fragment =========='),
      console.log('[TitleExtractor] Fragment length:', t.length),
      console.log('[TitleExtractor] Fragment type:', t.constructor.name));
    for (let e = 0; e < t.length; e++) {
      let n = t.get(e);
      if ((console.log(`[TitleExtractor] Node ${e}:`, n ? n.constructor.name : 'null'), !n)) {
        console.log(`[TitleExtractor] Node ${e} is null, skipping`);
        continue;
      }
      if (n instanceof fe) {
        (console.log(`[TitleExtractor] Node ${e} is XmlElement, tag:`, n.nodeName),
          console.log(`[TitleExtractor] Node ${e} has ${n.length} children`));
        let r = Sw(n);
        if (
          (console.log(`[TitleExtractor] Node ${e} extracted text: "${r}"`),
          console.log(`[TitleExtractor] Node ${e} trimmed length: ${r.trim().length}`),
          r.trim().length > 0)
        )
          return (console.log(`[TitleExtractor] \u2705 Returning title: "${r.trim()}"`), r.trim());
      } else if (n instanceof Ee) {
        let r = kw(n);
        if ((console.log(`[TitleExtractor] Node ${e} is XmlText: "${r}"`), r.trim().length > 0))
          return (
            console.log(`[TitleExtractor] \u2705 Returning title from XmlText: "${r.trim()}"`),
            r.trim()
          );
      } else console.log(`[TitleExtractor] Node ${e} is unknown type: ${n.constructor.name}`);
    }
    return (
      console.log('[TitleExtractor] \u274C No title found, returning "Untitled"'),
      'Untitled'
    );
  }
  function kw(t) {
    return t
      .toDelta()
      .map((n) => (typeof n.insert == 'string' ? n.insert : ''))
      .join('');
  }
  function Sw(t) {
    let e = '';
    return (
      t.forEach((n) => {
        n instanceof Ee ? (e += kw(n)) : n instanceof fe && (e += Sw(n));
      }),
      e
    );
  }
  function Cw(t, e = 'default') {
    let n = t.getXmlFragment(e);
    return hN(n);
  }
  function uh(t) {
    return t == null ? null : t.length === 36 || t.length === 26 ? t.toLowerCase() : t;
  }
  var Xi =
    /\[\[(?:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-z]{26}|[A-Za-z0-9_-]{22}))?(?:#(h_[A-Za-z0-9_-]{8}))?\]\]/gi;
  function Mw() {
    let t = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-',
      e = 'h_';
    for (let n = 0; n < 8; n++) e += t.charAt(Math.floor(Math.random() * t.length));
    return e;
  }
  function Tw(t) {
    return /^h_[A-Za-z0-9_-]{8}$/.test(t);
  }
  var vw = Xs.extend({
    addOptions() {
      return { levels: [1, 2, 3], HTMLAttributes: {} };
    },
    addAttributes() {
      return {
        ...this.parent?.(),
        collapsed: {
          default: !1,
          keepOnSplit: !1,
          parseHTML: (t) => t.getAttribute('data-collapsed') === 'true',
          renderHTML: (t) => (t.collapsed ? { 'data-collapsed': 'true' } : {}),
        },
        id: {
          default: null,
          parseHTML: (t) => t.getAttribute('data-heading-id'),
          renderHTML: (t) => (t.id ? { 'data-heading-id': t.id } : {}),
        },
      };
    },
    addKeyboardShortcuts() {
      return {
        ...this.parent?.(),
        'Mod-.': () => this.editor.commands.toggleHeadingCollapse(),
        'Mod-Shift-.': () => {
          let t = [];
          return (
            this.editor.state.doc.descendants(
              (n) => (n.type.name === 'heading' && t.push(n.attrs.collapsed), !0)
            ),
            t.some((n) => !n)
              ? this.editor.commands.collapseAllHeadings()
              : this.editor.commands.expandAllHeadings()
          );
        },
      };
    },
    addCommands() {
      return {
        ...this.parent?.(),
        toggleHeadingCollapse:
          () =>
          ({ tr: t, state: e, dispatch: n }) => {
            let { $from: r } = e.selection,
              o = null,
              i = null;
            for (let s = r.depth; s >= 0; s--) {
              let l = r.node(s);
              if (l.type.name === 'heading') {
                ((o = r.before(s)), (i = l));
                break;
              }
            }
            return o === null || i === null
              ? !1
              : (n && t.setNodeMarkup(o, void 0, { ...i.attrs, collapsed: !i.attrs.collapsed }),
                !0);
          },
        collapseAllHeadings:
          () =>
          ({ tr: t, state: e, dispatch: n }) => {
            let r = !1;
            return (
              e.doc.descendants((o, i) => {
                o.type.name === 'heading' &&
                  !o.attrs.collapsed &&
                  (n && t.setNodeMarkup(i, void 0, { ...o.attrs, collapsed: !0 }), (r = !0));
              }),
              r
            );
          },
        expandAllHeadings:
          () =>
          ({ tr: t, state: e, dispatch: n }) => {
            let r = !1;
            return (
              e.doc.descendants((o, i) => {
                o.type.name === 'heading' &&
                  o.attrs.collapsed &&
                  (n && t.setNodeMarkup(i, void 0, { ...o.attrs, collapsed: !1 }), (r = !0));
              }),
              r
            );
          },
      };
    },
    addNodeView() {
      return ({ node: t, HTMLAttributes: e, getPos: n, editor: r }) => {
        let o = document.createElement('div');
        o.className = 'heading-wrapper';
        let i = document.createElement('button');
        ((i.className = 'heading-collapse-toggle'),
          (i.contentEditable = 'false'),
          (i.type = 'button'),
          (i.tabIndex = -1),
          i.setAttribute('aria-label', 'Toggle heading collapse'));
        let s = t.attrs.level,
          l = document.createElement(`h${s}`);
        Object.entries(e).forEach(([c, d]) => {
          c !== 'data-collapsed' && c !== 'data-level' && l.setAttribute(c, String(d));
        });
        let a = (c, d) => {
          (o.setAttribute('data-collapsed', String(c)),
            o.setAttribute('data-level', String(d)),
            (i.textContent = c ? '\u25B8' : '\u25BE'),
            i.setAttribute('aria-expanded', String(!c)));
        };
        return (
          a(t.attrs.collapsed, s),
          i.addEventListener('click', (c) => {
            if ((c.preventDefault(), c.stopPropagation(), typeof n != 'function')) return;
            let d = n();
            if (typeof d != 'number') return;
            let u = r.state.doc.nodeAt(d);
            if (!u) return;
            let f = u.attrs.collapsed;
            r.chain()
              .focus(void 0, { scrollIntoView: !1 })
              .command(({ tr: h }) => {
                let p = n();
                return typeof p != 'number'
                  ? !1
                  : (h.setNodeMarkup(p, void 0, { ...u.attrs, collapsed: !f }), !0);
              })
              .run();
          }),
          o.appendChild(i),
          o.appendChild(l),
          {
            dom: o,
            contentDOM: l,
            update: (c) => {
              if (c.type !== this.type) return !1;
              let d = c.attrs.level,
                u = c.attrs.collapsed;
              return (a(u, d), d === s);
            },
          }
        );
      };
    },
    addProseMirrorPlugins() {
      return [
        ...(this.parent?.() ?? []),
        new E({
          key: new I('headingIdPlugin'),
          appendTransaction: (e, n, r) => {
            if (!e.some((l) => l.docChanged)) return null;
            let i = r.tr,
              s = !1;
            return (
              r.doc.descendants((l, a) => {
                if (l.type.name === 'heading') {
                  let c = l.attrs.id;
                  if (!c || !Tw(c)) {
                    let d = Mw();
                    ((i = i.setNodeMarkup(a, void 0, { ...l.attrs, id: d })), (s = !0));
                  }
                }
                return !0;
              }),
              s ? i : null
            );
          },
        }),
      ];
    },
  });
  var pN = new I('collapseDecorations');
  function Ew(t) {
    let e = [],
      n = [];
    t.forEach((o, i) => {
      let s = i,
        l = i + o.nodeSize;
      if (o.type.name === 'heading') {
        let a = o.attrs.level,
          c = o.attrs.collapsed,
          d = n.at(-1);
        for (; d && a <= d.level; )
          (d.hideFrom < s && e.push({ from: d.hideFrom, to: s }), n.pop(), (d = n.at(-1)));
        c && n.push({ level: a, hideFrom: l });
      }
    });
    let r = t.content.size;
    for (let o of n) o.hideFrom < r && e.push({ from: o.hideFrom, to: r });
    return e;
  }
  function Aw(t, e) {
    let n = [];
    if (e.length === 0) return W.empty;
    let r = [...e].sort((i, s) => i.from - s.from),
      o = [];
    for (let i of r) {
      let s = o.at(-1);
      s && i.from <= s.to ? (s.to = Math.max(s.to, i.to)) : o.push(i);
    }
    for (let i of o)
      t.nodesBetween(i.from, i.to, (s, l) =>
        l >= i.from && l < i.to
          ? (n.push(K.node(l, l + s.nodeSize, { class: 'collapsed-content' })), !1)
          : !0
      );
    return W.create(t, n);
  }
  var Nw = B.create({
    name: 'collapseDecorations',
    addProseMirrorPlugins() {
      return [
        new E({
          key: pN,
          state: {
            init(t, { doc: e }) {
              let n = Ew(e);
              return Aw(e, n);
            },
            apply(t, e) {
              if (t.docChanged) {
                let n = Ew(t.doc);
                return Aw(t.doc, n);
              }
              return e.map(t.mapping, t.doc);
            },
          },
          props: {
            decorations(t) {
              return this.getState(t);
            },
          },
        }),
      ];
    },
  });
  var mN = Math.pow(10, 8) * 24 * 60 * 60 * 1e3,
    x2 = -mN,
    Xa = 6048e5,
    Iw = 864e5;
  var gN = 3600;
  var Ow = gN * 24,
    k2 = Ow * 7,
    yN = Ow * 365.2425,
    bN = yN / 12,
    S2 = bN * 3,
    fh = Symbol.for('constructDateFrom');
  function Be(t, e) {
    return typeof t == 'function'
      ? t(e)
      : t && typeof t == 'object' && fh in t
        ? t[fh](e)
        : t instanceof Date
          ? new t.constructor(e)
          : new Date(e);
  }
  function ne(t, e) {
    return Be(e || t, t);
  }
  function Qa(t, e, n) {
    let r = ne(t, n?.in);
    return isNaN(e) ? Be(n?.in || t, NaN) : (e && r.setDate(r.getDate() + e), r);
  }
  var wN = {};
  function Pn() {
    return wN;
  }
  function dn(t, e) {
    let n = Pn(),
      r =
        e?.weekStartsOn ??
        e?.locale?.options?.weekStartsOn ??
        n.weekStartsOn ??
        n.locale?.options?.weekStartsOn ??
        0,
      o = ne(t, e?.in),
      i = o.getDay(),
      s = (i < r ? 7 : 0) + i - r;
    return (o.setDate(o.getDate() - s), o.setHours(0, 0, 0, 0), o);
  }
  function Cr(t, e) {
    return dn(t, { ...e, weekStartsOn: 1 });
  }
  function Za(t, e) {
    let n = ne(t, e?.in),
      r = n.getFullYear(),
      o = Be(n, 0);
    (o.setFullYear(r + 1, 0, 4), o.setHours(0, 0, 0, 0));
    let i = Cr(o),
      s = Be(n, 0);
    (s.setFullYear(r, 0, 4), s.setHours(0, 0, 0, 0));
    let l = Cr(s);
    return n.getTime() >= i.getTime() ? r + 1 : n.getTime() >= l.getTime() ? r : r - 1;
  }
  function hh(t) {
    let e = ne(t),
      n = new Date(
        Date.UTC(
          e.getFullYear(),
          e.getMonth(),
          e.getDate(),
          e.getHours(),
          e.getMinutes(),
          e.getSeconds(),
          e.getMilliseconds()
        )
      );
    return (n.setUTCFullYear(e.getFullYear()), +t - +n);
  }
  function Dw(t, ...e) {
    let n = Be.bind(null, t || e.find((r) => typeof r == 'object'));
    return e.map(n);
  }
  function ph(t, e) {
    let n = ne(t, e?.in);
    return (n.setHours(0, 0, 0, 0), n);
  }
  function Rw(t, e, n) {
    let [r, o] = Dw(n?.in, t, e),
      i = ph(r),
      s = ph(o),
      l = +i - hh(i),
      a = +s - hh(s);
    return Math.round((l - a) / Iw);
  }
  function Lw(t, e) {
    let n = Za(t, e),
      r = Be(e?.in || t, 0);
    return (r.setFullYear(n, 0, 4), r.setHours(0, 0, 0, 0), Cr(r));
  }
  function Pw(t) {
    return (
      t instanceof Date ||
      (typeof t == 'object' && Object.prototype.toString.call(t) === '[object Date]')
    );
  }
  function _w(t) {
    return !((!Pw(t) && typeof t != 'number') || isNaN(+ne(t)));
  }
  function Bw(t, e) {
    let n = ne(t, e?.in);
    return (n.setFullYear(n.getFullYear(), 0, 1), n.setHours(0, 0, 0, 0), n);
  }
  var xN = {
      lessThanXSeconds: { one: 'less than a second', other: 'less than {{count}} seconds' },
      xSeconds: { one: '1 second', other: '{{count}} seconds' },
      halfAMinute: 'half a minute',
      lessThanXMinutes: { one: 'less than a minute', other: 'less than {{count}} minutes' },
      xMinutes: { one: '1 minute', other: '{{count}} minutes' },
      aboutXHours: { one: 'about 1 hour', other: 'about {{count}} hours' },
      xHours: { one: '1 hour', other: '{{count}} hours' },
      xDays: { one: '1 day', other: '{{count}} days' },
      aboutXWeeks: { one: 'about 1 week', other: 'about {{count}} weeks' },
      xWeeks: { one: '1 week', other: '{{count}} weeks' },
      aboutXMonths: { one: 'about 1 month', other: 'about {{count}} months' },
      xMonths: { one: '1 month', other: '{{count}} months' },
      aboutXYears: { one: 'about 1 year', other: 'about {{count}} years' },
      xYears: { one: '1 year', other: '{{count}} years' },
      overXYears: { one: 'over 1 year', other: 'over {{count}} years' },
      almostXYears: { one: 'almost 1 year', other: 'almost {{count}} years' },
    },
    $w = (t, e, n) => {
      let r,
        o = xN[t];
      return (
        typeof o == 'string'
          ? (r = o)
          : e === 1
            ? (r = o.one)
            : (r = o.other.replace('{{count}}', e.toString())),
        n?.addSuffix ? (n.comparison && n.comparison > 0 ? 'in ' + r : r + ' ago') : r
      );
    };
  function ec(t) {
    return (e = {}) => {
      let n = e.width ? String(e.width) : t.defaultWidth;
      return t.formats[n] || t.formats[t.defaultWidth];
    };
  }
  var kN = {
      full: 'EEEE, MMMM do, y',
      long: 'MMMM do, y',
      medium: 'MMM d, y',
      short: 'MM/dd/yyyy',
    },
    SN = { full: 'h:mm:ss a zzzz', long: 'h:mm:ss a z', medium: 'h:mm:ss a', short: 'h:mm a' },
    CN = {
      full: "{{date}} 'at' {{time}}",
      long: "{{date}} 'at' {{time}}",
      medium: '{{date}}, {{time}}',
      short: '{{date}}, {{time}}',
    },
    zw = {
      date: ec({ formats: kN, defaultWidth: 'full' }),
      time: ec({ formats: SN, defaultWidth: 'full' }),
      dateTime: ec({ formats: CN, defaultWidth: 'full' }),
    };
  var MN = {
      lastWeek: "'last' eeee 'at' p",
      yesterday: "'yesterday at' p",
      today: "'today at' p",
      tomorrow: "'tomorrow at' p",
      nextWeek: "eeee 'at' p",
      other: 'P',
    },
    Uw = (t, e, n, r) => MN[t];
  function So(t) {
    return (e, n) => {
      let r = n?.context ? String(n.context) : 'standalone',
        o;
      if (r === 'formatting' && t.formattingValues) {
        let s = t.defaultFormattingWidth || t.defaultWidth,
          l = n?.width ? String(n.width) : s;
        o = t.formattingValues[l] || t.formattingValues[s];
      } else {
        let s = t.defaultWidth,
          l = n?.width ? String(n.width) : t.defaultWidth;
        o = t.values[l] || t.values[s];
      }
      let i = t.argumentCallback ? t.argumentCallback(e) : e;
      return o[i];
    };
  }
  var TN = {
      narrow: ['B', 'A'],
      abbreviated: ['BC', 'AD'],
      wide: ['Before Christ', 'Anno Domini'],
    },
    vN = {
      narrow: ['1', '2', '3', '4'],
      abbreviated: ['Q1', 'Q2', 'Q3', 'Q4'],
      wide: ['1st quarter', '2nd quarter', '3rd quarter', '4th quarter'],
    },
    EN = {
      narrow: ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'],
      abbreviated: [
        'Jan',
        'Feb',
        'Mar',
        'Apr',
        'May',
        'Jun',
        'Jul',
        'Aug',
        'Sep',
        'Oct',
        'Nov',
        'Dec',
      ],
      wide: [
        'January',
        'February',
        'March',
        'April',
        'May',
        'June',
        'July',
        'August',
        'September',
        'October',
        'November',
        'December',
      ],
    },
    AN = {
      narrow: ['S', 'M', 'T', 'W', 'T', 'F', 'S'],
      short: ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'],
      abbreviated: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
      wide: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
    },
    NN = {
      narrow: {
        am: 'a',
        pm: 'p',
        midnight: 'mi',
        noon: 'n',
        morning: 'morning',
        afternoon: 'afternoon',
        evening: 'evening',
        night: 'night',
      },
      abbreviated: {
        am: 'AM',
        pm: 'PM',
        midnight: 'midnight',
        noon: 'noon',
        morning: 'morning',
        afternoon: 'afternoon',
        evening: 'evening',
        night: 'night',
      },
      wide: {
        am: 'a.m.',
        pm: 'p.m.',
        midnight: 'midnight',
        noon: 'noon',
        morning: 'morning',
        afternoon: 'afternoon',
        evening: 'evening',
        night: 'night',
      },
    },
    IN = {
      narrow: {
        am: 'a',
        pm: 'p',
        midnight: 'mi',
        noon: 'n',
        morning: 'in the morning',
        afternoon: 'in the afternoon',
        evening: 'in the evening',
        night: 'at night',
      },
      abbreviated: {
        am: 'AM',
        pm: 'PM',
        midnight: 'midnight',
        noon: 'noon',
        morning: 'in the morning',
        afternoon: 'in the afternoon',
        evening: 'in the evening',
        night: 'at night',
      },
      wide: {
        am: 'a.m.',
        pm: 'p.m.',
        midnight: 'midnight',
        noon: 'noon',
        morning: 'in the morning',
        afternoon: 'in the afternoon',
        evening: 'in the evening',
        night: 'at night',
      },
    },
    ON = (t, e) => {
      let n = Number(t),
        r = n % 100;
      if (r > 20 || r < 10)
        switch (r % 10) {
          case 1:
            return n + 'st';
          case 2:
            return n + 'nd';
          case 3:
            return n + 'rd';
        }
      return n + 'th';
    },
    Hw = {
      ordinalNumber: ON,
      era: So({ values: TN, defaultWidth: 'wide' }),
      quarter: So({ values: vN, defaultWidth: 'wide', argumentCallback: (t) => t - 1 }),
      month: So({ values: EN, defaultWidth: 'wide' }),
      day: So({ values: AN, defaultWidth: 'wide' }),
      dayPeriod: So({
        values: NN,
        defaultWidth: 'wide',
        formattingValues: IN,
        defaultFormattingWidth: 'wide',
      }),
    };
  function Co(t) {
    return (e, n = {}) => {
      let r = n.width,
        o = (r && t.matchPatterns[r]) || t.matchPatterns[t.defaultMatchWidth],
        i = e.match(o);
      if (!i) return null;
      let s = i[0],
        l = (r && t.parsePatterns[r]) || t.parsePatterns[t.defaultParseWidth],
        a = Array.isArray(l) ? RN(l, (u) => u.test(s)) : DN(l, (u) => u.test(s)),
        c;
      ((c = t.valueCallback ? t.valueCallback(a) : a),
        (c = n.valueCallback ? n.valueCallback(c) : c));
      let d = e.slice(s.length);
      return { value: c, rest: d };
    };
  }
  function DN(t, e) {
    for (let n in t) if (Object.prototype.hasOwnProperty.call(t, n) && e(t[n])) return n;
  }
  function RN(t, e) {
    for (let n = 0; n < t.length; n++) if (e(t[n])) return n;
  }
  function Fw(t) {
    return (e, n = {}) => {
      let r = e.match(t.matchPattern);
      if (!r) return null;
      let o = r[0],
        i = e.match(t.parsePattern);
      if (!i) return null;
      let s = t.valueCallback ? t.valueCallback(i[0]) : i[0];
      s = n.valueCallback ? n.valueCallback(s) : s;
      let l = e.slice(o.length);
      return { value: s, rest: l };
    };
  }
  var LN = /^(\d+)(th|st|nd|rd)?/i,
    PN = /\d+/i,
    _N = {
      narrow: /^(b|a)/i,
      abbreviated: /^(b\.?\s?c\.?|b\.?\s?c\.?\s?e\.?|a\.?\s?d\.?|c\.?\s?e\.?)/i,
      wide: /^(before christ|before common era|anno domini|common era)/i,
    },
    BN = { any: [/^b/i, /^(a|c)/i] },
    $N = { narrow: /^[1234]/i, abbreviated: /^q[1234]/i, wide: /^[1234](th|st|nd|rd)? quarter/i },
    zN = { any: [/1/i, /2/i, /3/i, /4/i] },
    UN = {
      narrow: /^[jfmasond]/i,
      abbreviated: /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i,
      wide: /^(january|february|march|april|may|june|july|august|september|october|november|december)/i,
    },
    HN = {
      narrow: [/^j/i, /^f/i, /^m/i, /^a/i, /^m/i, /^j/i, /^j/i, /^a/i, /^s/i, /^o/i, /^n/i, /^d/i],
      any: [
        /^ja/i,
        /^f/i,
        /^mar/i,
        /^ap/i,
        /^may/i,
        /^jun/i,
        /^jul/i,
        /^au/i,
        /^s/i,
        /^o/i,
        /^n/i,
        /^d/i,
      ],
    },
    FN = {
      narrow: /^[smtwf]/i,
      short: /^(su|mo|tu|we|th|fr|sa)/i,
      abbreviated: /^(sun|mon|tue|wed|thu|fri|sat)/i,
      wide: /^(sunday|monday|tuesday|wednesday|thursday|friday|saturday)/i,
    },
    VN = {
      narrow: [/^s/i, /^m/i, /^t/i, /^w/i, /^t/i, /^f/i, /^s/i],
      any: [/^su/i, /^m/i, /^tu/i, /^w/i, /^th/i, /^f/i, /^sa/i],
    },
    WN = {
      narrow: /^(a|p|mi|n|(in the|at) (morning|afternoon|evening|night))/i,
      any: /^([ap]\.?\s?m\.?|midnight|noon|(in the|at) (morning|afternoon|evening|night))/i,
    },
    jN = {
      any: {
        am: /^a/i,
        pm: /^p/i,
        midnight: /^mi/i,
        noon: /^no/i,
        morning: /morning/i,
        afternoon: /afternoon/i,
        evening: /evening/i,
        night: /night/i,
      },
    },
    Vw = {
      ordinalNumber: Fw({
        matchPattern: LN,
        parsePattern: PN,
        valueCallback: (t) => parseInt(t, 10),
      }),
      era: Co({
        matchPatterns: _N,
        defaultMatchWidth: 'wide',
        parsePatterns: BN,
        defaultParseWidth: 'any',
      }),
      quarter: Co({
        matchPatterns: $N,
        defaultMatchWidth: 'wide',
        parsePatterns: zN,
        defaultParseWidth: 'any',
        valueCallback: (t) => t + 1,
      }),
      month: Co({
        matchPatterns: UN,
        defaultMatchWidth: 'wide',
        parsePatterns: HN,
        defaultParseWidth: 'any',
      }),
      day: Co({
        matchPatterns: FN,
        defaultMatchWidth: 'wide',
        parsePatterns: VN,
        defaultParseWidth: 'any',
      }),
      dayPeriod: Co({
        matchPatterns: WN,
        defaultMatchWidth: 'any',
        parsePatterns: jN,
        defaultParseWidth: 'any',
      }),
    };
  var mh = {
    code: 'en-US',
    formatDistance: $w,
    formatLong: zw,
    formatRelative: Uw,
    localize: Hw,
    match: Vw,
    options: { weekStartsOn: 0, firstWeekContainsDate: 1 },
  };
  function Ww(t, e) {
    let n = ne(t, e?.in);
    return Rw(n, Bw(n)) + 1;
  }
  function jw(t, e) {
    let n = ne(t, e?.in),
      r = +Cr(n) - +Lw(n);
    return Math.round(r / Xa) + 1;
  }
  function tc(t, e) {
    let n = ne(t, e?.in),
      r = n.getFullYear(),
      o = Pn(),
      i =
        e?.firstWeekContainsDate ??
        e?.locale?.options?.firstWeekContainsDate ??
        o.firstWeekContainsDate ??
        o.locale?.options?.firstWeekContainsDate ??
        1,
      s = Be(e?.in || t, 0);
    (s.setFullYear(r + 1, 0, i), s.setHours(0, 0, 0, 0));
    let l = dn(s, e),
      a = Be(e?.in || t, 0);
    (a.setFullYear(r, 0, i), a.setHours(0, 0, 0, 0));
    let c = dn(a, e);
    return +n >= +l ? r + 1 : +n >= +c ? r : r - 1;
  }
  function Kw(t, e) {
    let n = Pn(),
      r =
        e?.firstWeekContainsDate ??
        e?.locale?.options?.firstWeekContainsDate ??
        n.firstWeekContainsDate ??
        n.locale?.options?.firstWeekContainsDate ??
        1,
      o = tc(t, e),
      i = Be(e?.in || t, 0);
    return (i.setFullYear(o, 0, r), i.setHours(0, 0, 0, 0), dn(i, e));
  }
  function qw(t, e) {
    let n = ne(t, e?.in),
      r = +dn(n, e) - +Kw(n, e);
    return Math.round(r / Xa) + 1;
  }
  function Y(t, e) {
    let n = t < 0 ? '-' : '',
      r = Math.abs(t).toString().padStart(e, '0');
    return n + r;
  }
  var un = {
    y(t, e) {
      let n = t.getFullYear(),
        r = n > 0 ? n : 1 - n;
      return Y(e === 'yy' ? r % 100 : r, e.length);
    },
    M(t, e) {
      let n = t.getMonth();
      return e === 'M' ? String(n + 1) : Y(n + 1, 2);
    },
    d(t, e) {
      return Y(t.getDate(), e.length);
    },
    a(t, e) {
      let n = t.getHours() / 12 >= 1 ? 'pm' : 'am';
      switch (e) {
        case 'a':
        case 'aa':
          return n.toUpperCase();
        case 'aaa':
          return n;
        case 'aaaaa':
          return n[0];
        default:
          return n === 'am' ? 'a.m.' : 'p.m.';
      }
    },
    h(t, e) {
      return Y(t.getHours() % 12 || 12, e.length);
    },
    H(t, e) {
      return Y(t.getHours(), e.length);
    },
    m(t, e) {
      return Y(t.getMinutes(), e.length);
    },
    s(t, e) {
      return Y(t.getSeconds(), e.length);
    },
    S(t, e) {
      let n = e.length,
        r = t.getMilliseconds(),
        o = Math.trunc(r * Math.pow(10, n - 3));
      return Y(o, e.length);
    },
  };
  var Mo = {
      am: 'am',
      pm: 'pm',
      midnight: 'midnight',
      noon: 'noon',
      morning: 'morning',
      afternoon: 'afternoon',
      evening: 'evening',
      night: 'night',
    },
    gh = {
      G: function (t, e, n) {
        let r = t.getFullYear() > 0 ? 1 : 0;
        switch (e) {
          case 'G':
          case 'GG':
          case 'GGG':
            return n.era(r, { width: 'abbreviated' });
          case 'GGGGG':
            return n.era(r, { width: 'narrow' });
          default:
            return n.era(r, { width: 'wide' });
        }
      },
      y: function (t, e, n) {
        if (e === 'yo') {
          let r = t.getFullYear(),
            o = r > 0 ? r : 1 - r;
          return n.ordinalNumber(o, { unit: 'year' });
        }
        return un.y(t, e);
      },
      Y: function (t, e, n, r) {
        let o = tc(t, r),
          i = o > 0 ? o : 1 - o;
        if (e === 'YY') {
          let s = i % 100;
          return Y(s, 2);
        }
        return e === 'Yo' ? n.ordinalNumber(i, { unit: 'year' }) : Y(i, e.length);
      },
      R: function (t, e) {
        let n = Za(t);
        return Y(n, e.length);
      },
      u: function (t, e) {
        let n = t.getFullYear();
        return Y(n, e.length);
      },
      Q: function (t, e, n) {
        let r = Math.ceil((t.getMonth() + 1) / 3);
        switch (e) {
          case 'Q':
            return String(r);
          case 'QQ':
            return Y(r, 2);
          case 'Qo':
            return n.ordinalNumber(r, { unit: 'quarter' });
          case 'QQQ':
            return n.quarter(r, { width: 'abbreviated', context: 'formatting' });
          case 'QQQQQ':
            return n.quarter(r, { width: 'narrow', context: 'formatting' });
          default:
            return n.quarter(r, { width: 'wide', context: 'formatting' });
        }
      },
      q: function (t, e, n) {
        let r = Math.ceil((t.getMonth() + 1) / 3);
        switch (e) {
          case 'q':
            return String(r);
          case 'qq':
            return Y(r, 2);
          case 'qo':
            return n.ordinalNumber(r, { unit: 'quarter' });
          case 'qqq':
            return n.quarter(r, { width: 'abbreviated', context: 'standalone' });
          case 'qqqqq':
            return n.quarter(r, { width: 'narrow', context: 'standalone' });
          default:
            return n.quarter(r, { width: 'wide', context: 'standalone' });
        }
      },
      M: function (t, e, n) {
        let r = t.getMonth();
        switch (e) {
          case 'M':
          case 'MM':
            return un.M(t, e);
          case 'Mo':
            return n.ordinalNumber(r + 1, { unit: 'month' });
          case 'MMM':
            return n.month(r, { width: 'abbreviated', context: 'formatting' });
          case 'MMMMM':
            return n.month(r, { width: 'narrow', context: 'formatting' });
          default:
            return n.month(r, { width: 'wide', context: 'formatting' });
        }
      },
      L: function (t, e, n) {
        let r = t.getMonth();
        switch (e) {
          case 'L':
            return String(r + 1);
          case 'LL':
            return Y(r + 1, 2);
          case 'Lo':
            return n.ordinalNumber(r + 1, { unit: 'month' });
          case 'LLL':
            return n.month(r, { width: 'abbreviated', context: 'standalone' });
          case 'LLLLL':
            return n.month(r, { width: 'narrow', context: 'standalone' });
          default:
            return n.month(r, { width: 'wide', context: 'standalone' });
        }
      },
      w: function (t, e, n, r) {
        let o = qw(t, r);
        return e === 'wo' ? n.ordinalNumber(o, { unit: 'week' }) : Y(o, e.length);
      },
      I: function (t, e, n) {
        let r = jw(t);
        return e === 'Io' ? n.ordinalNumber(r, { unit: 'week' }) : Y(r, e.length);
      },
      d: function (t, e, n) {
        return e === 'do' ? n.ordinalNumber(t.getDate(), { unit: 'date' }) : un.d(t, e);
      },
      D: function (t, e, n) {
        let r = Ww(t);
        return e === 'Do' ? n.ordinalNumber(r, { unit: 'dayOfYear' }) : Y(r, e.length);
      },
      E: function (t, e, n) {
        let r = t.getDay();
        switch (e) {
          case 'E':
          case 'EE':
          case 'EEE':
            return n.day(r, { width: 'abbreviated', context: 'formatting' });
          case 'EEEEE':
            return n.day(r, { width: 'narrow', context: 'formatting' });
          case 'EEEEEE':
            return n.day(r, { width: 'short', context: 'formatting' });
          default:
            return n.day(r, { width: 'wide', context: 'formatting' });
        }
      },
      e: function (t, e, n, r) {
        let o = t.getDay(),
          i = (o - r.weekStartsOn + 8) % 7 || 7;
        switch (e) {
          case 'e':
            return String(i);
          case 'ee':
            return Y(i, 2);
          case 'eo':
            return n.ordinalNumber(i, { unit: 'day' });
          case 'eee':
            return n.day(o, { width: 'abbreviated', context: 'formatting' });
          case 'eeeee':
            return n.day(o, { width: 'narrow', context: 'formatting' });
          case 'eeeeee':
            return n.day(o, { width: 'short', context: 'formatting' });
          default:
            return n.day(o, { width: 'wide', context: 'formatting' });
        }
      },
      c: function (t, e, n, r) {
        let o = t.getDay(),
          i = (o - r.weekStartsOn + 8) % 7 || 7;
        switch (e) {
          case 'c':
            return String(i);
          case 'cc':
            return Y(i, e.length);
          case 'co':
            return n.ordinalNumber(i, { unit: 'day' });
          case 'ccc':
            return n.day(o, { width: 'abbreviated', context: 'standalone' });
          case 'ccccc':
            return n.day(o, { width: 'narrow', context: 'standalone' });
          case 'cccccc':
            return n.day(o, { width: 'short', context: 'standalone' });
          default:
            return n.day(o, { width: 'wide', context: 'standalone' });
        }
      },
      i: function (t, e, n) {
        let r = t.getDay(),
          o = r === 0 ? 7 : r;
        switch (e) {
          case 'i':
            return String(o);
          case 'ii':
            return Y(o, e.length);
          case 'io':
            return n.ordinalNumber(o, { unit: 'day' });
          case 'iii':
            return n.day(r, { width: 'abbreviated', context: 'formatting' });
          case 'iiiii':
            return n.day(r, { width: 'narrow', context: 'formatting' });
          case 'iiiiii':
            return n.day(r, { width: 'short', context: 'formatting' });
          default:
            return n.day(r, { width: 'wide', context: 'formatting' });
        }
      },
      a: function (t, e, n) {
        let o = t.getHours() / 12 >= 1 ? 'pm' : 'am';
        switch (e) {
          case 'a':
          case 'aa':
            return n.dayPeriod(o, { width: 'abbreviated', context: 'formatting' });
          case 'aaa':
            return n.dayPeriod(o, { width: 'abbreviated', context: 'formatting' }).toLowerCase();
          case 'aaaaa':
            return n.dayPeriod(o, { width: 'narrow', context: 'formatting' });
          default:
            return n.dayPeriod(o, { width: 'wide', context: 'formatting' });
        }
      },
      b: function (t, e, n) {
        let r = t.getHours(),
          o;
        switch (
          (r === 12 ? (o = Mo.noon) : r === 0 ? (o = Mo.midnight) : (o = r / 12 >= 1 ? 'pm' : 'am'),
          e)
        ) {
          case 'b':
          case 'bb':
            return n.dayPeriod(o, { width: 'abbreviated', context: 'formatting' });
          case 'bbb':
            return n.dayPeriod(o, { width: 'abbreviated', context: 'formatting' }).toLowerCase();
          case 'bbbbb':
            return n.dayPeriod(o, { width: 'narrow', context: 'formatting' });
          default:
            return n.dayPeriod(o, { width: 'wide', context: 'formatting' });
        }
      },
      B: function (t, e, n) {
        let r = t.getHours(),
          o;
        switch (
          (r >= 17
            ? (o = Mo.evening)
            : r >= 12
              ? (o = Mo.afternoon)
              : r >= 4
                ? (o = Mo.morning)
                : (o = Mo.night),
          e)
        ) {
          case 'B':
          case 'BB':
          case 'BBB':
            return n.dayPeriod(o, { width: 'abbreviated', context: 'formatting' });
          case 'BBBBB':
            return n.dayPeriod(o, { width: 'narrow', context: 'formatting' });
          default:
            return n.dayPeriod(o, { width: 'wide', context: 'formatting' });
        }
      },
      h: function (t, e, n) {
        if (e === 'ho') {
          let r = t.getHours() % 12;
          return (r === 0 && (r = 12), n.ordinalNumber(r, { unit: 'hour' }));
        }
        return un.h(t, e);
      },
      H: function (t, e, n) {
        return e === 'Ho' ? n.ordinalNumber(t.getHours(), { unit: 'hour' }) : un.H(t, e);
      },
      K: function (t, e, n) {
        let r = t.getHours() % 12;
        return e === 'Ko' ? n.ordinalNumber(r, { unit: 'hour' }) : Y(r, e.length);
      },
      k: function (t, e, n) {
        let r = t.getHours();
        return (
          r === 0 && (r = 24),
          e === 'ko' ? n.ordinalNumber(r, { unit: 'hour' }) : Y(r, e.length)
        );
      },
      m: function (t, e, n) {
        return e === 'mo' ? n.ordinalNumber(t.getMinutes(), { unit: 'minute' }) : un.m(t, e);
      },
      s: function (t, e, n) {
        return e === 'so' ? n.ordinalNumber(t.getSeconds(), { unit: 'second' }) : un.s(t, e);
      },
      S: function (t, e) {
        return un.S(t, e);
      },
      X: function (t, e, n) {
        let r = t.getTimezoneOffset();
        if (r === 0) return 'Z';
        switch (e) {
          case 'X':
            return Jw(r);
          case 'XXXX':
          case 'XX':
            return Mr(r);
          default:
            return Mr(r, ':');
        }
      },
      x: function (t, e, n) {
        let r = t.getTimezoneOffset();
        switch (e) {
          case 'x':
            return Jw(r);
          case 'xxxx':
          case 'xx':
            return Mr(r);
          default:
            return Mr(r, ':');
        }
      },
      O: function (t, e, n) {
        let r = t.getTimezoneOffset();
        switch (e) {
          case 'O':
          case 'OO':
          case 'OOO':
            return 'GMT' + Yw(r, ':');
          default:
            return 'GMT' + Mr(r, ':');
        }
      },
      z: function (t, e, n) {
        let r = t.getTimezoneOffset();
        switch (e) {
          case 'z':
          case 'zz':
          case 'zzz':
            return 'GMT' + Yw(r, ':');
          default:
            return 'GMT' + Mr(r, ':');
        }
      },
      t: function (t, e, n) {
        let r = Math.trunc(+t / 1e3);
        return Y(r, e.length);
      },
      T: function (t, e, n) {
        return Y(+t, e.length);
      },
    };
  function Yw(t, e = '') {
    let n = t > 0 ? '-' : '+',
      r = Math.abs(t),
      o = Math.trunc(r / 60),
      i = r % 60;
    return i === 0 ? n + String(o) : n + String(o) + e + Y(i, 2);
  }
  function Jw(t, e) {
    return t % 60 === 0 ? (t > 0 ? '-' : '+') + Y(Math.abs(t) / 60, 2) : Mr(t, e);
  }
  function Mr(t, e = '') {
    let n = t > 0 ? '-' : '+',
      r = Math.abs(t),
      o = Y(Math.trunc(r / 60), 2),
      i = Y(r % 60, 2);
    return n + o + e + i;
  }
  var Gw = (t, e) => {
      switch (t) {
        case 'P':
          return e.date({ width: 'short' });
        case 'PP':
          return e.date({ width: 'medium' });
        case 'PPP':
          return e.date({ width: 'long' });
        default:
          return e.date({ width: 'full' });
      }
    },
    Xw = (t, e) => {
      switch (t) {
        case 'p':
          return e.time({ width: 'short' });
        case 'pp':
          return e.time({ width: 'medium' });
        case 'ppp':
          return e.time({ width: 'long' });
        default:
          return e.time({ width: 'full' });
      }
    },
    KN = (t, e) => {
      let n = t.match(/(P+)(p+)?/) || [],
        r = n[1],
        o = n[2];
      if (!o) return Gw(t, e);
      let i;
      switch (r) {
        case 'P':
          i = e.dateTime({ width: 'short' });
          break;
        case 'PP':
          i = e.dateTime({ width: 'medium' });
          break;
        case 'PPP':
          i = e.dateTime({ width: 'long' });
          break;
        default:
          i = e.dateTime({ width: 'full' });
          break;
      }
      return i.replace('{{date}}', Gw(r, e)).replace('{{time}}', Xw(o, e));
    },
    Qw = { p: Xw, P: KN };
  var qN = /^D+$/,
    YN = /^Y+$/,
    JN = ['D', 'DD', 'YY', 'YYYY'];
  function Zw(t) {
    return qN.test(t);
  }
  function ex(t) {
    return YN.test(t);
  }
  function tx(t, e, n) {
    let r = GN(t, e, n);
    if ((console.warn(r), JN.includes(t))) throw new RangeError(r);
  }
  function GN(t, e, n) {
    let r = t[0] === 'Y' ? 'years' : 'days of the month';
    return `Use \`${t.toLowerCase()}\` instead of \`${t}\` (in \`${e}\`) for formatting ${r} to the input \`${n}\`; see: https://github.com/date-fns/date-fns/blob/master/docs/unicodeTokens.md`;
  }
  var XN = /[yYQqMLwIdDecihHKkms]o|(\w)\1*|''|'(''|[^'])+('|$)|./g,
    QN = /P+p+|P+|p+|''|'(''|[^'])+('|$)|./g,
    ZN = /^'([^]*?)'?$/,
    eI = /''/g,
    tI = /[a-zA-Z]/;
  function nc(t, e, n) {
    let r = Pn(),
      o = n?.locale ?? r.locale ?? mh,
      i =
        n?.firstWeekContainsDate ??
        n?.locale?.options?.firstWeekContainsDate ??
        r.firstWeekContainsDate ??
        r.locale?.options?.firstWeekContainsDate ??
        1,
      s =
        n?.weekStartsOn ??
        n?.locale?.options?.weekStartsOn ??
        r.weekStartsOn ??
        r.locale?.options?.weekStartsOn ??
        0,
      l = ne(t, n?.in);
    if (!_w(l)) throw new RangeError('Invalid time value');
    let a = e
      .match(QN)
      .map((d) => {
        let u = d[0];
        if (u === 'p' || u === 'P') {
          let f = Qw[u];
          return f(d, o.formatLong);
        }
        return d;
      })
      .join('')
      .match(XN)
      .map((d) => {
        if (d === "''") return { isToken: !1, value: "'" };
        let u = d[0];
        if (u === "'") return { isToken: !1, value: nI(d) };
        if (gh[u]) return { isToken: !0, value: d };
        if (u.match(tI))
          throw new RangeError(
            'Format string contains an unescaped latin alphabet character `' + u + '`'
          );
        return { isToken: !1, value: d };
      });
    o.localize.preprocessor && (a = o.localize.preprocessor(l, a));
    let c = { firstWeekContainsDate: i, weekStartsOn: s, locale: o };
    return a
      .map((d) => {
        if (!d.isToken) return d.value;
        let u = d.value;
        ((!n?.useAdditionalWeekYearTokens && ex(u)) ||
          (!n?.useAdditionalDayOfYearTokens && Zw(u))) &&
          tx(u, e, String(t));
        let f = gh[u[0]];
        return f(l, u, o.localize, c);
      })
      .join('');
  }
  function nI(t) {
    let e = t.match(ZN);
    return e ? e[1].replace(eI, "'") : t;
  }
  function nx(t, e, n) {
    return Qa(t, -e, n);
  }
  var rI = [
    { id: 'today', type: 'date', label: 'Today', description: "Insert today's date" },
    { id: 'yesterday', type: 'date', label: 'Yesterday', description: "Insert yesterday's date" },
    { id: 'tomorrow', type: 'date', label: 'Tomorrow', description: "Insert tomorrow's date" },
    { id: 'date', type: 'date', label: 'Date...', description: 'Pick a date from calendar' },
  ];
  function ox(t) {
    let e = t.toLowerCase();
    return rI.filter((n) => n.id.toLowerCase().startsWith(e));
  }
  function yh(t) {
    let e = new Date();
    switch (t.toLowerCase()) {
      case 'today':
        return nc(e, 'yyyy-MM-dd');
      case 'yesterday':
        return nc(nx(e, 1), 'yyyy-MM-dd');
      case 'tomorrow':
        return nc(Qa(e, 1), 'yyyy-MM-dd');
      case 'date':
        return null;
      default:
        return null;
    }
  }
  var rx = /\b\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])\b/g;
  function rc(t) {
    let e = [],
      n = new RegExp(rx.source, rx.flags),
      r;
    for (; (r = n.exec(t)) !== null; ) e.push({ index: r.index, date: r[0] });
    return e;
  }
  var $n = new Map(),
    ts = new Set(),
    lc = new Map(),
    ac = new Set();
  function oI(t, e, n = !1) {
    ($n.set(t, e), n ? ts.add(t) : ts.delete(t));
  }
  function iI(t, e, n) {
    let r = `${t}:${e}`;
    (lc.set(r, n), ac.delete(r));
  }
  function sI() {
    ($n.clear(), ts.clear(), lc.clear(), ac.clear());
  }
  function ix(t, e) {
    let r = t.resolve(e).start(),
      o = t.textBetween(r, e, '\0', '\0'),
      s = new RegExp(Xi.source + '$', 'i').exec(o);
    return s ? { from: r + s.index, to: e } : null;
  }
  function sx(t, e) {
    let r = t.resolve(e).end(),
      o = t.textBetween(e, r, '\0', '\0'),
      s = new RegExp('^' + Xi.source, 'i').exec(o);
    return s ? { from: e, to: e + s[0].length } : null;
  }
  var lI = B.create({
      name: 'iOSInterNoteLink',
      addProseMirrorPlugins() {
        return [
          new E({
            key: new I('iOSInterNoteLink'),
            state: {
              init(t, { doc: e }) {
                return px(e);
              },
              apply(t, e) {
                return t.docChanged || t.getMeta('forceDecoration') ? px(t.doc) : e;
              },
            },
            props: {
              decorations(t) {
                return this.getState(t);
              },
              handleClick(t, e, n) {
                let r = n.target,
                  o = null,
                  i = r,
                  s = 0;
                for (; i && s < 5; ) {
                  if (i.classList.contains('inter-note-link')) {
                    o = i;
                    break;
                  }
                  ((i = i.parentElement), s++);
                }
                if (!o) return !1;
                let l = o.getAttribute('data-note-id'),
                  a = o.getAttribute('data-heading-id');
                return !l && !a
                  ? !1
                  : ((l && ts.has(l)) || J('noteLink', { noteId: l, headingId: a }), !0);
              },
            },
          }),
        ];
      },
      addKeyboardShortcuts() {
        return {
          Backspace: () => {
            let { state: t, view: e } = this.editor,
              { selection: n } = t;
            if (!n.empty) return !1;
            let r = n.from,
              o = ix(t.doc, r);
            if (!o || (n.from === o.from && n.to === o.to)) return !1;
            let i = t.tr.setSelection(T.create(t.doc, o.from, o.to));
            return (e.dispatch(i), !0);
          },
          Delete: () => {
            let { state: t, view: e } = this.editor,
              { selection: n } = t;
            if (!n.empty) return !1;
            let r = n.from,
              o = sx(t.doc, r);
            if (!o || (n.from === o.from && n.to === o.to)) return !1;
            let i = t.tr.setSelection(T.create(t.doc, o.from, o.to));
            return (e.dispatch(i), !0);
          },
          ArrowLeft: () => {
            let { state: t, view: e } = this.editor,
              { selection: n } = t;
            if (!n.empty) return !1;
            let r = n.from,
              o = ix(t.doc, r);
            if (o) {
              let i = t.tr.setSelection(T.create(t.doc, o.from));
              return (e.dispatch(i), !0);
            }
            return !1;
          },
          ArrowRight: () => {
            let { state: t, view: e } = this.editor,
              { selection: n } = t;
            if (!n.empty) return !1;
            let r = n.from,
              o = sx(t.doc, r);
            if (o) {
              let i = t.tr.setSelection(T.create(t.doc, o.to));
              return (e.dispatch(i), !0);
            }
            return !1;
          },
        };
      },
    }),
    lx = /#[a-zA-Z][a-zA-Z0-9_]*/g,
    ax = 50,
    aI = /^h_[A-Za-z0-9_-]{8}$/;
  function cI(t) {
    return aI.test(t);
  }
  function cx(t) {
    let e = [],
      n = new RegExp(lx.source, lx.flags);
    return (
      t.descendants((r, o) => {
        if (!r.isText || !r.text || r.marks.some((a) => a.type.name === 'link')) return;
        let s = r.text,
          l;
        for (; (l = n.exec(s)) !== null; ) {
          let a = o + l.index,
            c = a + l[0].length,
            d = l[0].slice(1);
          if (cI(d)) continue;
          let u = d.toLowerCase();
          (u.length > ax && (u = u.slice(0, ax)),
            e.push(K.inline(a, c, { class: 'hashtag', 'data-tag': u })));
        }
      }),
      W.create(t, e)
    );
  }
  var dI = B.create({
      name: 'iOSHashtag',
      addProseMirrorPlugins() {
        return [
          new E({
            key: new I('iOSHashtag'),
            state: {
              init(t, { doc: e }) {
                return cx(e);
              },
              apply(t, e) {
                return t.docChanged ? cx(t.doc) : e.map(t.mapping, t.doc);
              },
            },
            props: {
              decorations(t) {
                return this.getState(t);
              },
            },
          }),
        ];
      },
    }),
    Ae = null,
    pn = [],
    fn = 0,
    vh = '',
    yt = null,
    ns = null,
    yx = '\u2192',
    Zi = new Map(),
    uI = 0;
  function bx(t, e) {
    let n = `req_${++uI}`;
    return new Promise((r, o) => {
      (Zi.set(n, { resolve: r, reject: o }),
        J(t, { ...e, requestId: n }),
        setTimeout(() => {
          Zi.has(n) && (Zi.delete(n), o(new Error(`Swift request ${t} timed out`)));
        }, 5e3));
    });
  }
  function fI(t, e) {
    let n = Zi.get(t);
    n && (Zi.delete(t), n.resolve(e));
  }
  async function hI(t) {
    try {
      return (await bx('searchNotesForAutocomplete', { query: t })) ?? [];
    } catch {
      return [];
    }
  }
  async function wh(t) {
    try {
      return (await bx('getHeadingsForNote', { noteId: t })) ?? [];
    } catch {
      return [];
    }
  }
  function pI(t) {
    try {
      let { $position: e } = t;
      if (!e || !e.doc) return null;
      let n = e.start(),
        r = e.pos;
      if (n < 0 || r < n || r > e.doc.content.size) return null;
      let o = e.doc.textBetween(n, r, '\0', '\0'),
        s = /\[\[([^\]]*?)$/.exec(o);
      if (!s) return null;
      let l = n + s.index,
        a = e.pos;
      return { range: { from: l, to: a }, query: s[1] ?? '', text: s[0] };
    } catch (e) {
      return (console.error('[iOSLinkAutocomplete] Error in findDoubleBracketMatch:', e), null);
    }
  }
  function mI(t) {
    let e = t.indexOf(yx);
    if (e !== -1 && yt)
      return {
        mode: 'pendingHeading',
        noteId: yt.noteId,
        noteTitle: yt.noteTitle,
        headingQuery: t.substring(e + 1),
      };
    let n = t.indexOf('#');
    if (n === -1) return { mode: 'note', headingQuery: t };
    let r = t.substring(0, n),
      o = t.substring(n + 1);
    return r
      ? /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-z]{26}|[A-Za-z0-9_-]{22})$/i.test(
          r
        )
        ? { mode: 'heading', noteId: r, headingQuery: o }
        : { mode: 'note', headingQuery: t }
      : { mode: 'sameNoteHeading', headingQuery: o };
  }
  function gI() {
    if (Ae) return Ae;
    let t = document.createElement('div');
    return (
      (t.className = 'link-suggestion-popup'),
      (t.style.cssText = `
    position: absolute;
    z-index: 1000;
    background: var(--bg-color, #fff);
    border: 1px solid var(--border-color, #e0e0e0);
    border-radius: 8px;
    box-shadow: 0 4px 12px rgba(0,0,0,0.15);
    max-height: 300px;
    overflow-y: auto;
    min-width: 250px;
    max-width: 350px;
  `),
      document.body.appendChild(t),
      (Ae = t),
      t
    );
  }
  function dx(t) {
    if (!Ae || !t) return;
    let e = t();
    if (!e) return;
    ((Ae.style.left = `${e.left}px`), (Ae.style.top = `${e.bottom + 4}px`));
    let n = Ae.getBoundingClientRect();
    (n.right > window.innerWidth && (Ae.style.left = `${window.innerWidth - n.width - 8}px`),
      n.bottom > window.innerHeight && (Ae.style.top = `${e.top - n.height - 4}px`));
  }
  function oc() {
    if (Ae) {
      if (pn.length === 0) {
        Ae.innerHTML = `
      <div style="padding: 12px 16px; color: var(--placeholder-color, #999); font-size: 14px;">
        ${vh ? 'No matching notes' : 'Type to search notes...'}
      </div>
    `;
        return;
      }
      ((Ae.innerHTML = pn
        .map((t, e) => {
          let r = e === fn ? 'rgba(0, 122, 255, 0.1)' : 'transparent';
          if (t.type === 'note')
            return `
          <div class="suggestion-item" data-index="${e}" style="
            padding: 10px 16px;
            cursor: pointer;
            background: ${r};
            border-bottom: 1px solid var(--border-color, #e0e0e0);
          ">
            <div style="font-weight: 500; font-size: 15px; color: var(--text-color);">${To(t.title)}</div>
            ${t.preview ? `<div style="font-size: 12px; color: var(--placeholder-color, #999); margin-top: 2px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${To(t.preview)}</div>` : ''}
          </div>
        `;
          if (t.type === 'heading') {
            let o = (t.level - 1) * 12;
            return `
          <div class="suggestion-item" data-index="${e}" style="
            padding: 8px 16px 8px ${16 + o}px;
            cursor: pointer;
            background: ${r};
            border-bottom: 1px solid var(--border-color, #e0e0e0);
          ">
            <div style="font-size: 14px; color: var(--text-color);">
              <span style="color: var(--placeholder-color, #999);">H${t.level}</span>
              ${To(t.text)}
            </div>
          </div>
        `;
          } else if (t.type === 'entireNote')
            return `
          <div class="suggestion-item" data-index="${e}" style="
            padding: 10px 16px;
            cursor: pointer;
            background: ${r};
            border-bottom: 1px solid var(--border-color, #e0e0e0);
          ">
            <div style="font-size: 14px; color: var(--link-color, #007aff);">
              Link to entire note: ${To(t.noteTitle)}
            </div>
          </div>
        `;
          return '';
        })
        .join('')),
        Ae.querySelectorAll('.suggestion-item').forEach((t) => {
          t.addEventListener('click', (e) => {
            let n = parseInt(e.currentTarget.dataset.index || '0', 10);
            xx(n);
          });
        }));
    }
  }
  function To(t) {
    let e = document.createElement('div');
    return ((e.textContent = t), e.innerHTML);
  }
  function wx(t, e, n) {
    if (n.type === 'note')
      (async () => {
        try {
          (await wh(n.id)).length <= 1
            ? ((yt = null),
              t
                .chain()
                .focus()
                .deleteRange({ from: e.from, to: e.to })
                .insertContent(`[[${n.id}]]`)
                .run())
            : ((yt = { noteId: n.id, noteTitle: n.title }),
              $n.set(n.id, n.title),
              t
                .chain()
                .focus()
                .deleteRange({ from: e.from, to: e.to })
                .insertContent(`[[${n.title} ${yx}`)
                .run());
        } catch (r) {
          (console.error('[iOSLinkAutocomplete] Failed to fetch headings:', r),
            (yt = null),
            t
              .chain()
              .focus()
              .deleteRange({ from: e.from, to: e.to })
              .insertContent(`[[${n.id}]]`)
              .run());
        }
      })();
    else if (n.type === 'heading') {
      let o = t.state.doc.textBetween(e.from, e.to, '\0', '\0').startsWith('[[#'),
        i = yt?.noteId ?? n.noteId;
      ((yt = null),
        o || i === Ve
          ? t
              .chain()
              .focus()
              .deleteRange({ from: e.from, to: e.to })
              .insertContent(`[[#${n.id}]]`)
              .run()
          : t
              .chain()
              .focus()
              .deleteRange({ from: e.from, to: e.to })
              .insertContent(`[[${i}#${n.id}]]`)
              .run());
    } else {
      let r = yt?.noteId ?? n.id;
      ((yt = null),
        t.chain().focus().deleteRange({ from: e.from, to: e.to }).insertContent(`[[${r}]]`).run());
    }
  }
  function xx(t) {
    let e = pn[t];
    if (!e || !ns) return;
    let { editor: n, range: r } = ns;
    wx(n, r, e);
  }
  function ux() {
    (Ae && (Ae.remove(), (Ae = null)), (pn = []), (fn = 0), (vh = ''), (yt = null), (ns = null));
  }
  function yI() {
    return {
      char: '[',
      allowSpaces: !0,
      pluginKey: new I('linkSuggestion'),
      findSuggestionMatch: pI,
      items: async ({ query: t }) => {
        try {
          vh = t;
          let e = mI(t);
          if (e.mode === 'sameNoteHeading') {
            if (!Ve)
              return (
                console.warn('[iOSLinkAutocomplete] No current note ID for same-note heading'),
                []
              );
            let n = await wh(Ve),
              r = $n.get(Ve) ?? 'This note';
            return (
              e.headingQuery
                ? n.filter((i) => i.text.toLowerCase().includes(e.headingQuery.toLowerCase()))
                : n
            )
              .slice(0, 10)
              .map((i) => ({
                type: 'heading',
                id: i.id,
                text: i.text,
                level: i.level,
                noteId: Ve,
                noteTitle: r,
              }));
          } else if (e.mode === 'pendingHeading' && e.noteId) {
            let n = await wh(e.noteId),
              r = e.noteTitle ?? $n.get(e.noteId) ?? 'Note',
              o = e.noteId,
              i = e.headingQuery
                ? n.filter((l) => l.text.toLowerCase().includes(e.headingQuery.toLowerCase()))
                : n,
              s = [{ type: 'entireNote', id: o, noteTitle: r }];
            for (let l of i.slice(0, 9))
              s.push({
                type: 'heading',
                id: l.id,
                text: l.text,
                level: l.level,
                noteId: o,
                noteTitle: r,
              });
            return s;
          } else return (await hI(e.headingQuery)).slice(0, 10);
        } catch (e) {
          return (console.error('[iOSLinkAutocomplete] Error in items:', e), []);
        }
      },
      command: ({ editor: t, range: e, props: n }) => {
        wx(t, e, n);
      },
      render: () => ({
        onStart: (t) => {
          ((ns = t), (pn = t.items ?? []), (fn = 0), gI(), dx(t.clientRect), oc());
        },
        onUpdate: (t) => {
          ((ns = t), (pn = t.items ?? []), (fn = 0), dx(t.clientRect), oc());
        },
        onKeyDown: (t) =>
          t.event.key === 'Escape'
            ? (ux(), (yt = null), !0)
            : t.event.key === 'ArrowDown'
              ? ((fn = (fn + 1) % Math.max(1, pn.length)), oc(), !0)
              : t.event.key === 'ArrowUp'
                ? ((fn = (fn - 1 + pn.length) % Math.max(1, pn.length)), oc(), !0)
                : t.event.key === 'Enter'
                  ? (xx(fn), !0)
                  : !1,
        onExit: () => {
          ux();
        },
      }),
    };
  }
  var he = null,
    Ht = [],
    Ut = 0,
    rs = null,
    kx = 0,
    cc = new Map(),
    bI = 0,
    es = new Map();
  function wI(t) {
    try {
      let { $position: e } = t;
      if (!e || !e.doc) return null;
      let n = e.start(),
        r = e.pos;
      if (n < 0 || r < n || r > e.doc.content.size) return null;
      let i = e.doc.textBetween(n, r, '\0', '\0').match(/@(\w*)$/);
      if (!i) return null;
      let s = n + (i.index ?? 0),
        l = s + i[0].length;
      return { range: { from: s, to: l }, query: i[1] ?? '', text: i[0] };
    } catch (e) {
      return (console.error('[iOSAtMention] Error in findAtMentionMatch:', e), null);
    }
  }
  function xI() {
    if (he) return he;
    let t = document.createElement('div');
    return ((t.className = 'at-suggestion-popup'), document.body.appendChild(t), (he = t), t);
  }
  function fx(t) {
    if (!he || !t) return;
    let e = t();
    if (!e) return;
    ((he.style.left = `${e.left}px`), (he.style.top = `${e.bottom + 4}px`));
    let n = he.getBoundingClientRect();
    (n.right > window.innerWidth && (he.style.left = `${window.innerWidth - n.width - 8}px`),
      n.bottom > window.innerHeight && (he.style.top = `${e.top - n.height - 4}px`));
  }
  function ic() {
    if (!he) return;
    if (((he.innerHTML = ''), Ht.length === 0)) {
      he.innerHTML = '<div style="padding: 8px 12px; color: #666;">No matches</div>';
      return;
    }
    let t = Ht.filter((r) => r.type === 'date'),
      e = Ht.filter((r) => r.type === 'user'),
      n = 0;
    if (t.length > 0) {
      let r = document.createElement('div');
      ((r.className = 'at-suggestion-section-header'),
        (r.textContent = 'Dates'),
        he.appendChild(r),
        t.forEach((o) => {
          let i = n++,
            s = document.createElement('div');
          ((s.className = 'at-suggestion-item'), i === Ut && s.classList.add('selected'));
          let l = document.createElement('div');
          l.style.cssText = 'flex: 1; display: flex; flex-direction: column;';
          let a = document.createElement('div');
          ((a.style.cssText = 'font-weight: 500;'), (a.textContent = o.label));
          let c = document.createElement('div');
          ((c.style.cssText = 'font-size: 12px; color: #666;'),
            (c.textContent = o.description),
            l.appendChild(a),
            l.appendChild(c),
            s.appendChild(l),
            s.addEventListener('click', () => {
              xh(i);
            }),
            he.appendChild(s));
        }));
    }
    if (e.length > 0) {
      let r = document.createElement('div');
      ((r.className = 'at-suggestion-section-header'),
        (r.textContent = 'People'),
        he.appendChild(r),
        e.forEach((o) => {
          let i = n++,
            s = document.createElement('div');
          ((s.className = 'at-suggestion-item'), i === Ut && s.classList.add('selected'));
          let l = document.createElement('div');
          ((l.style.cssText = `
        width: 32px;
        height: 32px;
        border-radius: 50%;
        background-color: ${kI(o.profileId)};
        color: white;
        display: flex;
        align-items: center;
        justify-content: center;
        font-weight: 600;
        font-size: 14px;
        flex-shrink: 0;
      `),
            (l.textContent = o.displayName.charAt(0).toUpperCase()));
          let a = document.createElement('div');
          a.style.cssText = 'flex: 1; display: flex; flex-direction: column; margin-left: 8px;';
          let c = document.createElement('div');
          ((c.style.cssText = 'font-weight: 500;'),
            (c.textContent = o.displayName + (o.isSelf ? ' (you)' : '')));
          let d = document.createElement('div');
          ((d.style.cssText = 'font-size: 12px; color: #666;'),
            (d.textContent = `@${o.handle}`),
            a.appendChild(c),
            a.appendChild(d),
            s.appendChild(l),
            s.appendChild(a),
            s.addEventListener('click', () => {
              xh(i);
            }),
            he.appendChild(s));
        }));
    } else if (t.length > 0) {
      let r = document.createElement('div');
      ((r.style.cssText =
        'padding: 12px; font-size: 12px; color: #666; font-style: italic; text-align: center;'),
        (r.textContent = 'Set up your @handle in Settings to mention people'),
        he.appendChild(r));
    }
  }
  function kI(t) {
    let e = 0;
    for (let r = 0; r < t.length; r++) e = t.charCodeAt(r) + ((e << 5) - e);
    return `hsl(${Math.abs(e % 360)}, 70%, 50%)`;
  }
  function xh(t) {
    let e = Ht[t];
    if (!e || !rs) return;
    let { editor: n, range: r } = rs;
    if (e.type === 'user') {
      (console.log(
        `[iOSAtMention] User selected: @${e.handle} (${e.displayName}, profileId=${e.profileId})`
      ),
        n.chain().focus().deleteRange({ from: r.from, to: r.to }).run(),
        n
          .chain()
          .focus()
          .insertMention({ profileId: e.profileId, handle: e.handle, displayName: e.displayName })
          .run(),
        dc());
      return;
    }
    let o = yh(e.id);
    if (o)
      (n.chain().focus().deleteRange({ from: r.from, to: r.to }).insertContent(o).run(),
        console.log(`[iOSAtMention] Inserted: ${e.id} -> ${o}`));
    else if (e.id === 'date') {
      n.chain().focus().deleteRange({ from: r.from, to: r.to }).run();
      let i = r.from,
        s = `datepicker_${++kx}`;
      (cc.set(s, { editor: n, position: i }),
        J('showDatePicker', { date: null, requestId: s }),
        console.log(`[iOSAtMention] Showing date picker with requestId: ${s}`));
    }
    dc();
  }
  function dc() {
    (he && (he.remove(), (he = null)), (Ht = []), (Ut = 0), (rs = null));
  }
  function SI() {
    return {
      char: '@',
      allowSpaces: !1,
      pluginKey: new I('atMention'),
      findSuggestionMatch: wI,
      items: async ({ query: t }) => {
        console.log(`[iOSAtMention] Query: "${t}"`);
        let e = ox(t);
        console.log(`[iOSAtMention] Found ${e.length} date keywords`);
        let n = [];
        return (
          window.webkit?.messageHandlers?.noteCove
            ? ((n = await new Promise((o) => {
                let i = `mentionusers_${++bI}`;
                (es.set(i, o),
                  J('getMentionUsers', { query: t, requestId: i }),
                  setTimeout(() => {
                    es.has(i) && (es.delete(i), o([]));
                  }, 500));
              })),
              console.log(`[iOSAtMention] Found ${n.length} user mentions`))
            : console.log('[iOSAtMention] Skipping user mentions (not in native environment)'),
          [...e, ...n]
        );
      },
      command: ({ editor: t, range: e, props: n }) => {
        let r = yh(n.id);
        r
          ? t.chain().focus().deleteRange({ from: e.from, to: e.to }).insertContent(r).run()
          : t
              .chain()
              .focus()
              .deleteRange({ from: e.from, to: e.to })
              .insertContent('YYYY-MM-DD')
              .run();
      },
      render: () => ({
        onStart: (t) => {
          (console.log('[iOSAtMention] onStart'),
            (rs = t),
            (Ht = t.items ?? []),
            (Ut = 0),
            xI(),
            fx(t.clientRect),
            ic());
        },
        onUpdate: (t) => {
          (console.log('[iOSAtMention] onUpdate'),
            (rs = t),
            (Ht = t.items ?? []),
            (Ut = 0),
            fx(t.clientRect),
            ic());
        },
        onKeyDown: (t) =>
          t.event.key === 'Escape'
            ? (dc(), !0)
            : t.event.key === 'ArrowDown'
              ? ((Ut = (Ut + 1) % Math.max(1, Ht.length)), ic(), !0)
              : t.event.key === 'ArrowUp'
                ? ((Ut = (Ut - 1 + Ht.length) % Math.max(1, Ht.length)), ic(), !0)
                : t.event.key === 'Enter'
                  ? (xh(Ut), !0)
                  : !1,
        onExit: () => {
          (console.log('[iOSAtMention] onExit'), dc());
        },
      }),
    };
  }
  var CI = z.create({
      name: 'mentionNode',
      group: 'inline',
      inline: !0,
      atom: !0,
      selectable: !0,
      draggable: !0,
      addOptions() {
        return { HTMLAttributes: { class: 'mention-chip' } };
      },
      addAttributes() {
        return {
          profileId: {
            default: '',
            parseHTML: (t) => t.getAttribute('data-profile-id'),
            renderHTML: (t) => ({ 'data-profile-id': t.profileId }),
          },
          handle: {
            default: '',
            parseHTML: (t) => t.getAttribute('data-handle'),
            renderHTML: (t) => ({ 'data-handle': t.handle }),
          },
          displayName: {
            default: '',
            parseHTML: (t) => t.getAttribute('data-display-name'),
            renderHTML: (t) => ({ 'data-display-name': t.displayName }),
          },
        };
      },
      parseHTML() {
        return [{ tag: 'span[data-mention-node]' }];
      },
      renderHTML({ HTMLAttributes: t, node: e }) {
        let n = e.attrs.handle,
          r = e.attrs.displayName;
        return [
          'span',
          L(this.options.HTMLAttributes, t, { 'data-mention-node': '' }),
          ['span', { class: 'mention-handle-hidden' }, `@${n} `],
          ['span', { class: 'mention-display-name' }, r],
        ];
      },
      renderText({ node: t }) {
        return `@${t.attrs.handle} ${t.attrs.displayName}`;
      },
      addCommands() {
        return {
          insertMention:
            (t) =>
            ({ chain: e }) =>
              e().insertContent({ type: this.name, attrs: t }).insertContent(' ').run(),
        };
      },
      addProseMirrorPlugins() {
        return [
          new E({
            key: new I('iOSMentionNodeClick'),
            props: {
              handleClick(t, e, n) {
                let o = n.target.closest('[data-mention-node]');
                if (o) {
                  let i = o.getAttribute('data-profile-id') ?? '',
                    s = o.getAttribute('data-handle') ?? '',
                    l = o.getAttribute('data-display-name') ?? '';
                  return (
                    console.log(`[iOSMentionNode] Clicked mention: @${s} (${l})`),
                    J('showMentionPopover', { profileId: i, handle: s, displayName: l }),
                    !0
                  );
                }
                return !1;
              },
            },
          }),
        ];
      },
    }),
    MI = B.create({
      name: 'iOSAtMention',
      addProseMirrorPlugins() {
        try {
          return [dh({ editor: this.editor, ...SI() })];
        } catch (t) {
          return (console.error('[iOSAtMention] Failed to create suggestion plugin:', t), []);
        }
      },
    });
  function hx(t) {
    let e = [];
    return (
      t.descendants((n, r) => {
        if (!n.isText || !n.text) return;
        let o = n.text,
          i = rc(o);
        for (let s of i) {
          let l = r + s.index,
            a = l + s.date.length,
            c = K.inline(l, a, { class: 'date-chip', 'data-date': s.date });
          e.push(c);
        }
      }),
      W.create(t, e)
    );
  }
  function TI(t, e, n) {
    let r = n.target;
    if (!r.classList.contains('date-chip')) return !1;
    let o = r.getAttribute('data-date');
    if (!o) return !1;
    console.log(`[iOSDateChip] Clicked on date: ${o} at position ${e}`);
    let { state: i } = t,
      s = i.doc.resolve(e),
      l = s.parent.maybeChild(s.index());
    if (!l || !l.isText)
      return (console.warn('[iOSDateChip] Could not find text node at position'), !1);
    let a = l.text || '',
      c = e - s.parentOffset,
      d = rc(a);
    for (let u of d) {
      let f = c + u.index,
        h = f + u.date.length;
      if (e >= f && e <= h && u.date === o) {
        let p = `datepicker_${++kx}`;
        (cc.set(p, { editor: t, position: f }),
          J('showDatePicker', { date: o, requestId: p }),
          console.log(`[iOSDateChip] Showing date picker for: ${o} (requestId: ${p})`));
        break;
      }
    }
    return (n.preventDefault(), !0);
  }
  var vI = B.create({
      name: 'iOSDateChip',
      addProseMirrorPlugins() {
        return [
          new E({
            key: new I('dateChip'),
            state: {
              init(t, { doc: e }) {
                return hx(e);
              },
              apply(t, e) {
                return t.docChanged ? hx(t.doc) : e.map(t.mapping, t.doc);
              },
            },
            props: {
              decorations(t) {
                return this.getState(t);
              },
              handleClick(t, e, n) {
                return TI(t, e, n);
              },
            },
          }),
        ];
      },
    }),
    EI = B.create({
      name: 'iOSLinkAutocomplete',
      addProseMirrorPlugins() {
        try {
          return [dh({ editor: this.editor, ...yI() })];
        } catch (t) {
          return (
            console.error('[iOSLinkAutocomplete] Failed to create suggestion plugin:', t),
            []
          );
        }
      },
    });
  function px(t) {
    let e = [],
      n = new RegExp(Xi.source, Xi.flags);
    return (
      t.descendants((r, o) => {
        if (!r.isText || !r.text) return;
        let i = r.text,
          s;
        for (; (s = n.exec(i)) !== null; ) {
          let l = o + s.index,
            a = l + s[0].length,
            c = s[1] || null,
            d = s[2] || null;
          if (!c && !d) continue;
          let u = uh(c ?? null),
            f = !u && !!d,
            h = f ? Ve : u;
          if (!h) continue;
          let p = ts.has(h),
            m = d ? `${h}:${d}` : null,
            g,
            y = !1;
          d && m && ((g = lc.get(m)), (y = g === null));
          let b;
          f
            ? g
              ? (b = `#${g}`)
              : g === null
                ? (b = '#[heading not found]')
                : (b = '#...')
            : ((b = $n.get(h) ?? 'Loading...'),
              d && (g ? (b += `#${g}`) : g === null && (b += '#[heading not found]')));
          let x = 'inter-note-link';
          p ? (x = 'inter-note-link-broken') : y && (x = 'inter-note-link-heading-broken');
          let M = h,
            S = d,
            O = f,
            v = K.widget(
              a,
              () => {
                let _ = document.createElement('span');
                return (
                  (_.className = x),
                  O || _.setAttribute('data-note-id', M),
                  S && _.setAttribute('data-heading-id', S),
                  O && _.setAttribute('data-same-note', 'true'),
                  _.setAttribute('role', p ? 'text' : 'link'),
                  (_.textContent = `[[${b}]]`),
                  _
                );
              },
              { side: -1 }
            ),
            P = K.inline(l, a, { class: 'inter-note-link-hidden' });
          (e.push(P, v),
            !f && !$n.has(h) && ($n.set(h, 'Loading...'), J('requestNoteTitle', { noteId: h })),
            d &&
              m &&
              !lc.has(m) &&
              (ac.has(m) || (ac.add(m), J('requestHeadingText', { noteId: h, headingId: d }))));
        }
      }),
      W.create(t, e)
    );
  }
  var AI = z.create({
      name: 'notecoveImage',
      group: 'block',
      atom: !0,
      draggable: !0,
      addAttributes() {
        return {
          imageId: {
            default: null,
            parseHTML: (t) => t.getAttribute('data-image-id'),
            renderHTML: (t) => (t.imageId ? { 'data-image-id': t.imageId } : {}),
          },
          sdId: {
            default: null,
            parseHTML: (t) => t.getAttribute('data-sd-id'),
            renderHTML: (t) => (t.sdId ? { 'data-sd-id': t.sdId } : {}),
          },
          alt: {
            default: '',
            parseHTML: (t) => t.querySelector('img')?.getAttribute('alt') ?? '',
            renderHTML: () => ({}),
          },
          caption: {
            default: '',
            parseHTML: (t) => t.querySelector('figcaption')?.textContent ?? '',
            renderHTML: () => ({}),
          },
          width: {
            default: null,
            parseHTML: (t) => t.getAttribute('data-width'),
            renderHTML: (t) => (t.width ? { 'data-width': t.width } : {}),
          },
          linkHref: {
            default: null,
            parseHTML: (t) => t.getAttribute('data-link-href'),
            renderHTML: (t) => (t.linkHref ? { 'data-link-href': t.linkHref } : {}),
          },
        };
      },
      parseHTML() {
        return [{ tag: 'figure.notecove-image' }];
      },
      renderHTML({ node: t, HTMLAttributes: e }) {
        let { imageId: n, sdId: r, alt: o, caption: i, width: s } = t.attrs,
          l = n && r ? `notecove://image/${r}/${n}` : '';
        console.log(`[NotecoveImage] renderHTML: imageId=${n}, sdId=${r}, src=${l}`);
        let a = s ? `width: ${s}` : '';
        return [
          'figure',
          L(e, { class: 'notecove-image' }),
          ['img', { src: l, alt: o, style: a, class: 'notecove-image-element' }],
          i ? ['figcaption', {}, i] : ['figcaption', { style: 'display: none' }],
        ];
      },
      addCommands() {
        return {
          insertNotecoveImage:
            (t) =>
            ({ commands: e }) =>
              e.insertContent({ type: this.name, attrs: t }),
        };
      },
    }),
    NI = z.create({
      name: 'bulletList',
      group: 'block list',
      content: '(listItem | taskItem)+',
      parseHTML() {
        return [{ tag: 'ul' }];
      },
      renderHTML({ HTMLAttributes: t }) {
        return ['ul', L(t), 0];
      },
      addCommands() {
        return {
          toggleBulletList:
            () =>
            ({ commands: t }) =>
              t.toggleList('bulletList', 'listItem'),
        };
      },
      addKeyboardShortcuts() {
        return { 'Mod-Shift-8': () => this.editor.commands.toggleBulletList() };
      },
    });
  function II(t) {
    return t === 'unchecked' ? 'checked' : t === 'checked' ? 'nope' : 'unchecked';
  }
  var OI = z.create({
    name: 'taskItem',
    addOptions() {
      return { nested: !0, HTMLAttributes: {} };
    },
    content() {
      return this.options.nested ? 'paragraph block*' : 'paragraph+';
    },
    defining: !0,
    addAttributes() {
      return {
        checked: {
          default: 'unchecked',
          keepOnSplit: !1,
          parseHTML: (t) => {
            let e = t.getAttribute('data-checked');
            return e === 'checked' || e === 'true'
              ? 'checked'
              : e === 'nope'
                ? 'nope'
                : 'unchecked';
          },
          renderHTML: (t) => ({ 'data-checked': t.checked }),
        },
      };
    },
    parseHTML() {
      return [{ tag: `li[data-type="${this.name}"]`, priority: 51 }];
    },
    renderHTML({ HTMLAttributes: t }) {
      return [
        'li',
        L(this.options.HTMLAttributes, t, { 'data-type': this.name }),
        [
          'label',
          { class: 'task-checkbox-wrapper', contenteditable: 'false' },
          ['span', { class: 'task-checkbox' }],
        ],
        ['div', { class: 'task-content' }, 0],
      ];
    },
    addKeyboardShortcuts() {
      return {
        Enter: () => this.editor.commands.splitListItem(this.name),
        'Shift-Tab': () => this.editor.commands.liftListItem(this.name),
        Tab: () => this.editor.commands.sinkListItem(this.name),
      };
    },
    addCommands() {
      return {
        toggleTaskItem:
          () =>
          ({ state: t, chain: e, editor: n }) => {
            let { $from: r } = t.selection,
              o = !1,
              i = !1;
            for (let s = r.depth; s > 0; s--) {
              let l = r.node(s);
              if (l.type.name === 'taskItem') {
                o = !0;
                break;
              }
              if (l.type.name === 'listItem') {
                i = !0;
                break;
              }
            }
            if (o) {
              let s = n.schema.nodes.listItem;
              if (!s) return !1;
              let l = -1;
              for (let a = r.depth; a > 0; a--)
                if (r.node(a).type.name === 'taskItem') {
                  l = r.before(a);
                  break;
                }
              return l === -1
                ? !1
                : e()
                    .command(({ tr: a }) => (a.setNodeMarkup(l, s, {}), !0))
                    .run();
            }
            if (i) {
              let s = -1;
              for (let l = r.depth; l > 0; l--)
                if (r.node(l).type.name === 'listItem') {
                  s = r.before(l);
                  break;
                }
              return s === -1
                ? !1
                : e()
                    .command(
                      ({ tr: l }) => (l.setNodeMarkup(s, this.type, { checked: 'unchecked' }), !0)
                    )
                    .run();
            }
            return e()
              .toggleBulletList()
              .command(({ tr: s, state: l }) => {
                let { $from: a } = l.selection;
                for (let c = a.depth; c > 0; c--)
                  if (a.node(c).type.name === 'listItem') {
                    let d = a.before(c);
                    return (s.setNodeMarkup(d, this.type, { checked: 'unchecked' }), !0);
                  }
                return !1;
              })
              .run();
          },
      };
    },
    addNodeView() {
      return ({ node: t, HTMLAttributes: e, getPos: n, editor: r }) => {
        let o = document.createElement('li'),
          i = document.createElement('label'),
          s = document.createElement('span'),
          l = document.createElement('div');
        ((i.className = 'task-checkbox-wrapper'),
          (i.contentEditable = 'false'),
          (s.className = 'task-checkbox'),
          (l.className = 'task-content'));
        let a = (d) => {
          ((o.dataset.checked = d),
            (o.dataset.type = 'taskItem'),
            (s.textContent = ''),
            (s.className = 'task-checkbox'),
            d === 'checked'
              ? ((s.textContent = '\u2713'), s.classList.add('task-checkbox-checked'))
              : d === 'nope' &&
                ((s.textContent = '\u2717'), s.classList.add('task-checkbox-nope')));
        };
        (i.addEventListener('click', (d) => {
          if ((d.preventDefault(), d.stopPropagation(), !r.isEditable || typeof n != 'function'))
            return;
          let u = n();
          if (typeof u != 'number') return;
          let f = r.state.doc.nodeAt(u);
          if (!f) return;
          let h = f.attrs.checked,
            p = II(h);
          r.chain()
            .focus(void 0, { scrollIntoView: !1 })
            .command(({ tr: m }) => {
              let g = n();
              return typeof g != 'number'
                ? !1
                : (m.setNodeMarkup(g, void 0, { ...f.attrs, checked: p }), !0);
            })
            .run();
        }),
          Object.entries(this.options.HTMLAttributes).forEach(([d, u]) => {
            o.setAttribute(d, String(u));
          }),
          Object.entries(e).forEach(([d, u]) => {
            o.setAttribute(d, String(u));
          }));
        let c = t.attrs.checked;
        return (
          a(c),
          i.appendChild(s),
          o.appendChild(i),
          o.appendChild(l),
          {
            dom: o,
            contentDOM: l,
            update: (d) => {
              if (d.type !== this.type) return !1;
              let u = d.attrs.checked;
              return (a(u), !0);
            },
          }
        );
      };
    },
  });
  function J(t, e = {}) {
    window.webkit?.messageHandlers?.noteCove?.postMessage({ action: t, ...e });
  }
  var DI = 5;
  function Qi(t, e) {
    let n = performance.now() - e;
    n > DI && console.log(`[PERF] ${t}: ${n.toFixed(1)}ms`);
  }
  var A = null,
    ee = null,
    Ve = null,
    hn = null,
    zn = null,
    RI = 1e3,
    _n = !1;
  function mx(t) {
    let e = atob(t),
      n = new Uint8Array(e.length);
    for (let r = 0; r < e.length; r++) n[r] = e.charCodeAt(r);
    return n;
  }
  function kh(t) {
    let e = '';
    for (let n = 0; n < t.length; n++) e += String.fromCharCode(t[n]);
    return btoa(e);
  }
  function Bn() {
    zn && (clearTimeout(zn), (zn = null));
  }
  function LI() {
    return ee ? Cw(ee, 'default') : 'Untitled';
  }
  function sc() {
    if (!A || !ee || !Ve) return;
    let t = performance.now();
    try {
      let e = performance.now(),
        n = hn ? bo(ee, hn) : bo(ee);
      if ((Qi('performAutoSave.encodeStateAsUpdate', e), n.length <= 2)) return;
      let r = performance.now(),
        o = kh(n);
      Qi('performAutoSave.base64', r);
      let i = performance.now();
      ((hn = wo(ee)), Qi('performAutoSave.encodeStateVector', i));
      let s = LI();
      (J('autoSave', { noteId: Ve, updateBase64: o, title: s }), Qi('performAutoSave.total', t));
    } catch (e) {
      console.error('[ios-editor] Auto-save error:', e);
    }
  }
  function gx() {
    _n ||
      (Bn(),
      (zn = setTimeout(() => {
        ((zn = null), sc());
      }, RI)));
  }
  var Sh = new Map();
  function Sx() {
    return `oembed_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  }
  function Cx(t) {
    try {
      return new URL(t).hostname.replace(/^www\./, '');
    } catch {
      return t;
    }
  }
  var PI = z.create({
    name: 'oembedUnfurl',
    group: 'block',
    atom: !0,
    draggable: !0,
    addAttributes() {
      return {
        url: { default: '' },
        oembedType: { default: null },
        title: { default: null },
        description: { default: null },
        thumbnailUrl: { default: null },
        providerName: { default: null },
        providerUrl: { default: null },
        authorName: { default: null },
        html: { default: null },
        width: { default: null },
        height: { default: null },
        fetchedAt: { default: null },
        isLoading: { default: !1 },
        error: { default: null },
        errorType: { default: null },
      };
    },
    parseHTML() {
      return [{ tag: 'div[data-oembed-unfurl]' }];
    },
    renderHTML({ HTMLAttributes: t }) {
      return ['div', L(t, { 'data-oembed-unfurl': '' })];
    },
    addCommands() {
      return {
        insertUnfurl:
          (t) =>
          ({ commands: e }) =>
            e.insertContent({ type: this.name, attrs: { url: t, isLoading: !0 } }),
        updateUnfurl:
          (t) =>
          ({ commands: e }) =>
            e.updateAttributes(this.name, t),
        deleteUnfurl:
          () =>
          ({ commands: t }) =>
            t.deleteNode(this.name),
      };
    },
    addNodeView() {
      return ({ node: t, getPos: e, editor: n }) => {
        let r = document.createElement('div');
        ((r.className = 'oembed-unfurl-wrapper'), (r.contentEditable = 'false'));
        let o = (l) => {
            let a = Cx(l.url);
            if (l.isLoading)
              r.innerHTML = `
            <div class="unfurl-card unfurl-loading">
              <div class="unfurl-skeleton">
                <div class="skeleton-title"></div>
                <div class="skeleton-desc"></div>
                <div class="skeleton-meta"></div>
              </div>
            </div>
          `;
            else if (l.error)
              r.innerHTML = `
            <div class="unfurl-card unfurl-error">
              <div class="unfurl-error-content">
                <span class="unfurl-error-icon">\u26A0\uFE0F</span>
                <span class="unfurl-error-text">Preview not available</span>
                <button class="unfurl-retry-btn" data-action="retry">Try Again</button>
                <button class="unfurl-delete-btn" data-action="delete">\u2715</button>
              </div>
            </div>
          `;
            else {
              let d = l.thumbnailUrl
                  ? `<img class="unfurl-thumbnail" src="${l.thumbnailUrl}" alt="" loading="lazy" />`
                  : '',
                u = l.title || l.url,
                f = l.providerName || a;
              r.innerHTML = `
            <div class="unfurl-card">
              ${d}
              <div class="unfurl-content">
                <div class="unfurl-title">${To(u)}</div>
                <div class="unfurl-meta">
                  <span class="unfurl-provider">${To(f)}</span>
                </div>
              </div>
            </div>
          `;
            }
            r.querySelectorAll('[data-action]').forEach((d) => {
              d.addEventListener('click', (u) => {
                (u.preventDefault(), u.stopPropagation());
                let f = d.dataset.action,
                  h = typeof e == 'function' ? e() : void 0;
                if (f === 'open') J('openUrl', { url: l.url });
                else if (f === 'refresh' || f === 'retry') {
                  if (typeof h == 'number') {
                    let p = n.state.tr.setNodeMarkup(h, void 0, {
                      ...l,
                      isLoading: !0,
                      error: null,
                      errorType: null,
                    });
                    (n.view.dispatch(p), i(l.url, e, l));
                  }
                } else if (f === 'delete' && typeof h == 'number') {
                  let p = n.state.tr.delete(h, h + t.nodeSize);
                  n.view.dispatch(p);
                }
              });
            });
            let c = r.querySelector('.unfurl-card');
            c &&
              !l.isLoading &&
              !l.error &&
              c.addEventListener('click', () => {
                J('openUrl', { url: l.url });
              });
          },
          i = (l, a, c) => {
            let d = Sx();
            (Sh.set(d, { getPos: a, attrs: c }), J('fetchOEmbed', { url: l, requestId: d }));
          },
          s = t.attrs;
        return (
          o(s),
          s.isLoading && !s.title && !s.fetchedAt && i(s.url, e, s),
          {
            dom: r,
            update: (l) => (l.type.name !== 'oembedUnfurl' ? !1 : (o(l.attrs), !0)),
            destroy: () => {},
          }
        );
      };
    },
  });
  function _I(t, e) {
    let n = Sh.get(t);
    if (!n) return;
    Sh.delete(t);
    let r = n.getPos();
    if (typeof r != 'number' || !A) return;
    let o = n.attrs;
    if (e.success && e.data) {
      let i = A.state.tr.setNodeMarkup(r, void 0, {
        ...o,
        oembedType: e.data.type,
        title: e.data.title ?? null,
        description: e.data.description ?? e.data.author_name ?? null,
        thumbnailUrl: e.data.thumbnail_url ?? null,
        providerName: e.data.provider_name ?? null,
        providerUrl: e.data.provider_url ?? null,
        authorName: e.data.author_name ?? null,
        html: e.data.html ?? null,
        width: e.data.width ?? null,
        height: e.data.height ?? null,
        fetchedAt: Date.now(),
        isLoading: !1,
        error: null,
        errorType: null,
      });
      A.view.dispatch(i);
    } else {
      let i = A.state.tr.setNodeMarkup(r, void 0, {
        ...o,
        isLoading: !1,
        error: e.error ?? 'Failed to fetch preview',
        errorType: e.errorType ?? null,
      });
      A.view.dispatch(i);
    }
  }
  var BI = He.create({
      name: 'commentMark',
      excludes: '',
      addAttributes() {
        return {
          threadId: {
            default: null,
            parseHTML: (t) => t.getAttribute('data-thread-id'),
            renderHTML: (t) => (t.threadId ? { 'data-thread-id': t.threadId } : {}),
          },
        };
      },
      parseHTML() {
        return [{ tag: 'span[data-comment-mark]' }];
      },
      renderHTML({ HTMLAttributes: t }) {
        return ['span', L(t, { 'data-comment-mark': '', class: 'comment-highlight' }), 0];
      },
      addCommands() {
        return {
          setCommentMark:
            (t) =>
            ({ tr: e, state: n, dispatch: r }) => {
              let { from: o, to: i } = n.selection,
                s = n.schema.marks[this.name];
              if (!s) return !1;
              let l = s.create({ threadId: t });
              return (r && (e.addMark(o, i, l), r(e)), !0);
            },
          toggleCommentMark:
            (t) =>
            ({ commands: e }) =>
              e.toggleMark(this.name, { threadId: t }),
          unsetCommentMark:
            () =>
            ({ commands: t }) =>
              t.unsetMark(this.name),
          removeCommentMarkById:
            (t) =>
            ({ tr: e, state: n, dispatch: r }) => {
              let { doc: o } = n,
                i = !1;
              return (
                o.descendants((s, l) => {
                  if (s.isText) {
                    let a = s.marks.filter(
                      (c) => c.type.name === this.name && c.attrs.threadId === t
                    );
                    a.length > 0 &&
                      a.forEach((c) => {
                        (e.removeMark(l, l + s.nodeSize, c), (i = !0));
                      });
                  }
                }),
                i && r && r(e),
                i
              );
            },
        };
      },
      addProseMirrorPlugins() {
        return [
          new E({
            key: new I('commentMarkClick'),
            props: {
              handleClick(t, e, n) {
                let o = n.target.closest('.comment-highlight');
                if (o) {
                  let i = o.getAttribute('data-thread-id');
                  if (i) return (J('commentClicked', { threadId: i }), !0);
                }
                return !1;
              },
            },
          }),
        ];
      },
    }),
    uc = new Map(),
    Ch = new Set(),
    Mh = new I('iOSWebLinkChips'),
    Th = new Map();
  function $I(t) {
    if (Ch.has(t) || uc.has(t)) return;
    Ch.add(t);
    let e = Sx();
    (Th.set(e, { url: t }), J('fetchChipMetadata', { url: t, requestId: e }));
  }
  function zI(t, e) {
    let n = Th.get(t);
    if (n && (Th.delete(t), Ch.delete(n.url), uc.set(n.url, e ?? {}), A)) {
      let r = A.state.tr.setMeta(Mh, { refresh: !0 });
      A.view.dispatch(r);
    }
  }
  var UI = Dl.extend({
    addAttributes() {
      return {
        ...this.parent?.(),
        displayMode: {
          default: 'auto',
          parseHTML: (t) => t.getAttribute('data-display-mode') ?? 'auto',
          renderHTML: (t) =>
            !t.displayMode || t.displayMode === 'auto'
              ? {}
              : { 'data-display-mode': t.displayMode },
        },
      };
    },
    addOptions() {
      return {
        ...this.parent?.(),
        openOnClick: !1,
        HTMLAttributes: { class: 'web-link', rel: 'noopener noreferrer' },
      };
    },
    addProseMirrorPlugins() {
      let t = this.parent?.() ?? [];
      return [
        new E({
          key: Mh,
          state: {
            init(n, r) {
              return bh(r.doc);
            },
            apply(n, r, o, i) {
              return n.getMeta(Mh)?.refresh || n.docChanged ? bh(i.doc) : r;
            },
          },
          props: {
            decorations(n) {
              return this.getState(n);
            },
            handleClick(n, r, o) {
              let s = o.target.closest('.link-chip');
              if (s) {
                let l = s.getAttribute('data-url');
                return (l && J('openUrl', { url: l }), !0);
              }
              return !1;
            },
          },
        }),
        ...t,
      ];
    },
  });
  function bh(t) {
    let e = [];
    return (
      t.descendants((n, r) => {
        if (!n.isText) return !0;
        let o = n.marks.find((a) => a.type.name === 'link');
        if (!o) return !0;
        let i = o.attrs.href,
          s = o.attrs.displayMode ?? 'auto',
          l = r + n.nodeSize;
        return (
          s === 'chip' &&
            (e.push(K.inline(r, l, { class: 'web-link-hidden' })),
            e.push(K.widget(l, () => HI(i), { side: 1 })),
            uc.has(i) || $I(i)),
          s === 'unfurl' && e.push(K.inline(r, l, { class: 'web-link-hidden' })),
          !0
        );
      }),
      W.create(t, e)
    );
  }
  function HI(t) {
    let e = Cx(t),
      n = uc.get(t),
      r = n?.title || e,
      o = n?.favicon,
      i = document.createElement('span');
    if (
      ((i.className = 'link-chip'), i.setAttribute('data-url', t), i.setAttribute('title', t), o)
    ) {
      let l = document.createElement('img');
      ((l.src = o), (l.alt = ''), (l.className = 'link-chip-favicon'), i.appendChild(l));
    } else {
      let l = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      (l.setAttribute('class', 'link-chip-icon'),
        l.setAttribute('viewBox', '0 0 24 24'),
        l.setAttribute('fill', 'none'),
        l.setAttribute('stroke', 'currentColor'),
        l.setAttribute('stroke-width', '2'));
      let a = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      a.setAttribute('d', 'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71');
      let c = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      (c.setAttribute('d', 'M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71'),
        l.appendChild(a),
        l.appendChild(c),
        i.appendChild(l));
    }
    let s = document.createElement('span');
    return ((s.className = 'link-chip-title'), (s.textContent = r), i.appendChild(s), i);
  }
  var Mx = {
    init(t = 'editor') {
      let e = document.getElementById(t);
      return e
        ? ((ee = new Bt()),
          (A = new Lg({
            element: e,
            extensions: [
              Ly.configure({ heading: !1, bulletList: !1, history: !1 }),
              vw.configure({ levels: [1, 2, 3] }),
              Nw,
              NI,
              Rl,
              OI,
              ju.configure({ resizable: !1 }),
              fi,
              di,
              ui,
              UI,
              AI,
              $l.configure({ placeholder: 'Start writing...' }),
              xw.configure({ document: ee, field: 'content' }),
              lI,
              dI,
              CI,
              MI,
              vI,
              EI,
              PI,
              BI,
            ],
            editorProps: {
              attributes: { class: 'prose prose-sm sm:prose focus:outline-none' },
              handlePaste: (n, r) => {
                let o = r.clipboardData?.items;
                if (!o) return !1;
                for (let i = 0; i < o.length; i++) {
                  let s = o[i];
                  if (s.type.startsWith('image/')) {
                    let l = s.getAsFile();
                    if (l) {
                      r.preventDefault();
                      let a = new FileReader();
                      return (
                        (a.onload = () => {
                          let c = a.result.split(',')[1],
                            d = l.type;
                          J('imagePasted', { base64: c, mimeType: d });
                        }),
                        a.readAsDataURL(l),
                        !0
                      );
                    }
                  }
                }
                return !1;
              },
            },
            onUpdate: () => {
              let n = performance.now();
              (gx(), Qi('onUpdate', n));
            },
            onFocus: () => {
              (J('focused'), ee && X(ee, () => {}, 'warmup'));
            },
            onBlur: () => {
              (J('blurred'), zn && (Bn(), sc()));
            },
          })),
          J('ready'),
          !0)
        : (J('error', { message: `Container #${t} not found` }), !1);
    },
    loadFromYjs(t, e, n = !1) {
      if (!A || !ee) return (J('error', { message: 'Editor not initialized' }), !1);
      (Bn(), (_n = !0));
      try {
        Ve = t;
        let r = mx(e);
        (Yf(ee, r, 'load'), (hn = wo(ee)));
        let o = A.isEmpty;
        return (
          n || o
            ? ((_n = !1),
              A.chain()
                .setContent([{ type: 'heading', attrs: { level: 1 }, content: [] }])
                .focus('end')
                .run(),
              gx())
            : (_n = !1),
          J('loaded', { noteId: t }),
          !0
        );
      } catch (r) {
        return (
          (_n = !1),
          J('error', {
            message: `Failed to load: ${r instanceof Error ? r.message : 'Unknown error'}`,
          }),
          !1
        );
      }
    },
    loadFromHTML(t, e) {
      return A
        ? ((Ve = t), A.commands.setContent(e), J('loaded', { noteId: t }), !0)
        : (J('error', { message: 'Editor not initialized' }), !1);
    },
    newDocument(t) {
      return !A || !ee
        ? (J('error', { message: 'Editor not initialized' }), !1)
        : (Bn(),
          (_n = !0),
          (Ve = t),
          A.chain()
            .setContent([{ type: 'heading', attrs: { level: 1 }, content: [] }])
            .focus('end')
            .run(),
          (hn = wo(ee)),
          (_n = !1),
          J('loaded', { noteId: t }),
          !0);
    },
    getYjsState() {
      if (!ee) return null;
      let t = bo(ee);
      return kh(t);
    },
    syncAndGetUpdate() {
      if ((Bn(), !A || !ee)) return null;
      try {
        let t = hn ? bo(ee, hn) : bo(ee);
        return ((hn = wo(ee)), J('synced', { noteId: Ve }), kh(t));
      } catch (t) {
        return (
          J('error', {
            message: `Failed to sync: ${t instanceof Error ? t.message : 'Unknown error'}`,
          }),
          null
        );
      }
    },
    applyRemoteUpdate(t, e) {
      if (!A || !ee)
        return (console.log('[ios-editor] applyRemoteUpdate: editor not initialized'), !1);
      if (Ve !== t)
        return (
          console.log(
            `[ios-editor] applyRemoteUpdate: note mismatch (current: ${Ve}, received: ${t})`
          ),
          !1
        );
      try {
        zn && (Bn(), sc());
        let n = mx(e);
        return (
          Yf(ee, n, 'remote'),
          (hn = wo(ee)),
          console.log(`[ios-editor] Applied remote update: ${n.length} bytes`),
          J('remoteUpdateApplied', { noteId: t }),
          !0
        );
      } catch (n) {
        return (console.error('[ios-editor] Failed to apply remote update:', n), !1);
      }
    },
    getHTML() {
      return A?.getHTML() || '';
    },
    getJSON() {
      return A?.getJSON() || {};
    },
    toggleBold() {
      A?.chain().focus().toggleBold().run();
    },
    toggleItalic() {
      A?.chain().focus().toggleItalic().run();
    },
    toggleUnderline() {
      A?.chain().focus().toggleUnderline().run();
    },
    toggleStrike() {
      A?.chain().focus().toggleStrike().run();
    },
    toggleCode() {
      A?.chain().focus().toggleCode().run();
    },
    toggleHeading(t) {
      A?.chain().focus().toggleHeading({ level: t }).run();
    },
    setParagraph() {
      A?.chain().focus().setParagraph().run();
    },
    toggleBulletList() {
      A?.chain().focus().toggleBulletList().run();
    },
    toggleOrderedList() {
      A?.chain().focus().toggleOrderedList().run();
    },
    toggleTaskList() {
      A?.chain().focus().toggleTaskItem().run();
    },
    toggleBlockquote() {
      A?.chain().focus().toggleBlockquote().run();
    },
    toggleCodeBlock() {
      A?.chain().focus().toggleCodeBlock().run();
    },
    setHorizontalRule() {
      A?.chain().focus().setHorizontalRule().run();
    },
    setLink(t) {
      A?.chain().focus().setLink({ href: t }).run();
    },
    unsetLink() {
      A?.chain().focus().unsetLink().run();
    },
    insertNotecoveImage(t, e, n) {
      if (
        (console.log(`[NoteCoveEditor] insertNotecoveImage called: imageId=${t}, sdId=${e}`), !A)
      ) {
        console.error('[NoteCoveEditor] insertNotecoveImage: editor not initialized');
        return;
      }
      (A?.chain()
        .focus()
        .insertNotecoveImage({ imageId: t, sdId: e, alt: n || '' })
        .run(),
        setTimeout(() => {
          let r = document.querySelectorAll('.notecove-image img');
          (console.log(`[NoteCoveEditor] After insertion: found ${r.length} images`),
            r.forEach((o, i) => {
              let s = o;
              console.log(
                `[NoteCoveEditor] Image ${i}: src=${s.src}, complete=${s.complete}, naturalWidth=${s.naturalWidth}`
              );
            }));
        }, 100),
        J('imageInserted', { imageId: t, sdId: e }));
    },
    insertTable(t = 3, e = 3) {
      A?.chain().focus().insertTable({ rows: t, cols: e, withHeaderRow: !0 }).run();
    },
    addRowBefore() {
      A?.chain().focus().addRowBefore().run();
    },
    addRowAfter() {
      A?.chain().focus().addRowAfter().run();
    },
    addColumnBefore() {
      A?.chain().focus().addColumnBefore().run();
    },
    addColumnAfter() {
      A?.chain().focus().addColumnAfter().run();
    },
    deleteRow() {
      A?.chain().focus().deleteRow().run();
    },
    deleteColumn() {
      A?.chain().focus().deleteColumn().run();
    },
    deleteTable() {
      A?.chain().focus().deleteTable().run();
    },
    undo() {
      A?.chain().focus().undo().run();
    },
    redo() {
      A?.chain().focus().redo().run();
    },
    focus() {
      A?.commands.focus();
    },
    blur() {
      A?.commands.blur();
    },
    setEditable(t) {
      A?.setEditable(t);
    },
    isEditable() {
      return A?.isEditable ?? !1;
    },
    setNoteTitle(t, e, n = !1) {
      (oI(t, e, n), this.refreshLinkDecorations());
    },
    clearNoteTitleCache() {
      sI();
    },
    setHeadingText(t, e, n) {
      (iI(t, e, n), this.refreshLinkDecorations());
    },
    refreshLinkDecorations() {
      if (!A) return;
      let t = A.state.tr.setMeta('forceDecoration', !0);
      A.view.dispatch(t);
    },
    resolveSwiftRequest(t, e) {
      fI(t, e);
    },
    isLinkAutocompleteActive() {
      return Ae !== null;
    },
    setOEmbedResult(t, e) {
      _I(t, e);
    },
    setChipMetadata(t, e) {
      zI(t, e);
    },
    getSelectionForComment() {
      if (!A) return null;
      let { from: t, to: e, empty: n } = A.state.selection;
      if (n) return { from: t, to: e, text: '' };
      let r = A.state.doc.textBetween(t, e, ' ');
      return { from: t, to: e, text: r };
    },
    applyCommentMark(t, e, n) {
      return A
        ? (A.chain().focus().setTextSelection({ from: e, to: n }).setCommentMark(t).run(), !0)
        : !1;
    },
    removeCommentMark(t) {
      if (!A) return !1;
      let { doc: e, schema: n } = A.state,
        r = n.marks.commentMark;
      if (!r) return !1;
      let o = !1,
        i = A.state.tr;
      return (
        e.descendants((s, l) => {
          if (s.isText) {
            let a = s.marks.filter((c) => c.type === r && c.attrs.threadId === t);
            if (a.length > 0) {
              o = !0;
              let c = a[0];
              i.removeMark(l, l + s.nodeSize, c);
            }
          }
        }),
        o && A.view.dispatch(i),
        o
      );
    },
    flushPendingChanges() {
      zn && (Bn(), sc());
    },
    handleDatePickerResult(t, e) {
      console.log(`[NoteCoveEditor] handleDatePickerResult: requestId=${t}, date=${e}`);
      let n = cc.get(t);
      if (!n) {
        console.warn(`[NoteCoveEditor] No callback found for requestId: ${t}`);
        return;
      }
      let { editor: r, position: o } = n;
      if (typeof r.chain == 'function')
        (r.chain().focus().insertContentAt(o, e).run(),
          console.log(`[NoteCoveEditor] Inserted date at position ${o}: ${e}`));
      else {
        let { state: i, dispatch: s } = r,
          l = i.tr,
          a = i.doc.resolve(o),
          c = a.parent.maybeChild(a.index());
        if (c && c.isText) {
          let d = c.text || '',
            u = o - a.parentOffset,
            f = rc(d);
          for (let h of f) {
            let p = u + h.index,
              m = p + h.date.length;
            if (o >= p && o <= m) {
              (l.replaceWith(p, m, i.schema.text(e)),
                s(l),
                console.log(`[NoteCoveEditor] Replaced date at ${p}-${m}: ${h.date} -> ${e}`));
              break;
            }
          }
        }
      }
      cc.delete(t);
    },
    handleMentionUsersResult(t, e) {
      console.log(`[NoteCoveEditor] handleMentionUsersResult: requestId=${t}`);
      let n = es.get(t);
      if (!n) {
        console.warn(`[NoteCoveEditor] No callback found for requestId: ${t}`);
        return;
      }
      try {
        let r = JSON.parse(e);
        console.log(`[NoteCoveEditor] Parsed ${r.length} users`);
        let o = r.map((i) => ({
          type: 'user',
          profileId: i.profileId,
          handle: i.handle,
          displayName: i.displayName,
          isSelf: i.isSelf ?? !1,
        }));
        n(o);
      } catch (r) {
        (console.error('[NoteCoveEditor] Failed to parse users JSON:', r), n([]));
      }
      es.delete(t);
    },
    destroy() {
      (Bn(), A?.destroy(), (A = null), (ee = null), (Ve = null), (_n = !1));
    },
    get editor() {
      return A;
    },
  };
  window.NoteCoveEditor = Mx;
  var FI = Mx;
  return Ox(VI);
})();
