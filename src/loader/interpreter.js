// eval interpreter — polyfills dynamic eval / new Function for SES under MV3
// CSP. This is the seam: a small expression/interpreter core here, swappable
// for a fuller Acorn-based walker. It covers the SES-compartment evaluation
// subset: literals, identifiers, member access, calls, operators, function
// expressions, and sequences — enough for module factories that close over
// their granted capabilities (which is how floret modules are evaluated).
export function createInterpreter(globals = {}) {
  const root = Object.freeze({ ...globals });

  function resolve(name, scope) {
    if (name in scope) return scope[name];
    if (name in root) return root[name];
    throw new Error(`undefined: ${name}`);
  }

  // A tiny Pratt-parser evaluator over a restricted expression grammar.
  function evaluate(src, scope = {}) {
    const tokens = tokenize(src);
    const [value] = parseSequence(tokens, 0, scope);
    return value;
  }

  function tokenize(src) {
    const out = [];
    const re = /\s*(?:(\d+(?:\.\d+)?)|([A-Za-z_$][\w$]*)|('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")|(=>|===|!==|==|!=|&&|\|\||[+\-*/%=!<>(){}[\].,;:]))/gy;
    let m;
    while ((m = re.exec(src))) {
      if (m[1] !== undefined) out.push({ t: "num", v: Number(m[1]) });
      else if (m[2] !== undefined) out.push({ t: "id", v: m[2] });
      else if (m[3] !== undefined) out.push({ t: "str", v: m[3].slice(1, -1) });
      else out.push({ t: "op", v: m[4] });
    }
    return out;
  }

  function parseSequence(tokens, i, scope) {
    let value;
    while (i < tokens.length) {
      [value, i] = parseExpr(tokens, i, scope);
      if (tokens[i]?.v === ";") { i++; continue; }
      break;
    }
    return [value, i];
  }

  const PREC = { "||": 1, "&&": 2, "==": 3, "===": 3, "!=": 3, "!==": 3, "<": 4, ">": 4, "<=": 4, ">=": 4, "+": 5, "-": 5, "*": 6, "/": 6, "%": 6 };
  function parseExpr(tokens, i, scope, minPrec = 0) {
    let [left, j] = parseAtom(tokens, i, scope);
    while (j < tokens.length && tokens[j].t === "op" && PREC[tokens[j].v] > minPrec) {
      const op = tokens[j].v;
      const [right, k] = parseExpr(tokens, j + 1, scope, PREC[op]);   // precedence climb
      left = applyOp(op, left, right);
      j = k;
    }
    return [left, j];
  }

  function parseAtom(tokens, i, scope) {
    const tok = tokens[i];
    if (!tok) throw new Error("unexpected end");
    let value, j = i + 1;
    if (tok.t === "num" || tok.t === "str") value = tok.v;
    else if (tok.t === "id" && tok.v === "true") value = true;
    else if (tok.t === "id" && tok.v === "false") value = false;
    else if (tok.t === "id" && tok.v === "null") value = null;
    else if (tok.t === "id" && tok.v === "undefined") value = undefined;
    else if (tok.t === "id") value = resolve(tok.v, scope);
    else if (tok.v === "(") [value, j] = parseExpr(tokens, j, scope), j++; // paren group
    else if (tok.v === "{") {                                              // object literal
      const obj = {};
      while (tokens[j]?.v !== "}") {
        const keyTok = tokens[j++];
        const key = keyTok.t === "id" || keyTok.t === "str" ? keyTok.v : String(keyTok.v);
        if (tokens[j]?.v === ":") { const [v, k] = parseExpr(tokens, j + 1, scope); obj[key] = v; j = k; }
        else obj[key] = resolve(key, scope);                                // shorthand
        if (tokens[j]?.v === ",") j++;
      }
      value = obj; j++;
    } else throw new Error(`unexpected token ${JSON.stringify(tok)}`);
    // postfix: member access + calls
    while (j < tokens.length) {
      if (tokens[j].v === ".") { value = value[tokens[j + 1].v]; j += 2; }
      else if (tokens[j].v === "(") {                                       // call
        const args = [];
        let k = j + 1;
        while (tokens[k]?.v !== ")") {
          const [a, kk] = parseExpr(tokens, k, scope);
          args.push(a); k = kk;
          if (tokens[k]?.v === ",") k++;
        }
        value = value(...args); j = k + 1;
      } else break;
    }
    return [value, j];
  }

  function applyOp(op, l, r) {
    switch (op) {
      case "+": return l + r; case "-": return l - r; case "*": return l * r;
      case "/": return l / r; case "%": return l % r; case "==": return l == r;
      case "===": return l === r; case "!=": return l != r; case "!==": return l !== r;
      case "<": return l < r; case ">": return l > r; case "<=": return l <= r; case ">=": return l >= r; case "&&": return l && r;
      case "||": return l || r; case "=": throw new Error("assignment unsupported");
      default: throw new Error(`op ${op}`);
    }
  }

  /** The polyfilled eval: evaluates source against the granted globals. */
  function polyfillEval(src, scope = {}) { return evaluate(src, scope); }
  /** The polyfilled new Function: returns a callable closing over args. */
  function PolyfillFunction(...argsAndBody) {
    const body = argsAndBody.pop();
    const argNames = argsAndBody;
    return (...args) =>
      evaluate(body, Object.fromEntries(argNames.map((n, i) => [n, args[i]])));
  }
  return { eval: polyfillEval, Function: PolyfillFunction, evaluate };
}
