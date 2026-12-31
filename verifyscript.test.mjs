// Calls the functions that have a contract with generated inputs. The inputs that meet the
// @requires clauses have to meet the @ensures clauses. Run it with: node --test verifyscript.test.mjs
import { findCounterexample } from '@verifyscript/core';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';

const files = ['src/extension.ts', 'src/loaders.ts', 'src/lods.manager.ts', 'src/lods.promise.ts', 'src/utils.internal.ts', 'src/worker/loader.mainthread.ts'];
const whole = [0, 1, 2, 3, 5, 10, 11, 30, 31, 60, 61, 500, 1000, 1024, 2048, 4096, 8192];
const special = [NaN, Infinity, -Infinity, -0, -1, 1e15, 0.001];
const formats = [1021, 1022, 1023, 1026, 1027, 1028, 1033, 33776];
const texts = ['', '0', 'false', 'true', 'color', '_', 'mesh_1', 'https://cdn.example.com/lod0.glb', 'https://cdn.example.com/lod0.glb_mesh_1', 'https://cdn.example.com/models/', '/lods/a.gltf', './a.webp', 'a.png', 'data:,', 'blob:x', 'localhost', '127.0.0.1', '192.168.178.20', 'example.com', 'needle.tools', 'cloud.needle.tools', 'AMD Radeon RX 6800 XT', 'NVIDIA GeForce RTX 4090', 'Intel(R) Iris(TM) Plus Graphics 640', 'Mozilla/5.0 (iPhone)', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'EffectMaterial', 'CopyShader', 'CubeCamera', 'OrthographicCamera', 'default', 'product'];

// implies(a, b) must not evaluate b if a is false.
function lazy(clause) {
  const { expression } = ts.createSourceFile('clause.ts', clause, ts.ScriptTarget.Latest, true).statements[0];
  if (!ts.isCallExpression(expression) || expression.expression.getText() !== 'implies') return `(${clause})`;
  return `(!(${expression.arguments[0].getText()}) || (${expression.arguments[1].getText()}))`;
}

function generate(type, integer, onlyWhole) {
  const pick = (values) => values[integer(0, values.length - 1)];
  const options = type.split('|').map((option) => option.trim());
  const option = pick(options);
  if (option === 'number' && onlyWhole) return pick([() => pick(whole), () => integer(-5, 100)])();
  if (option === 'number') return pick([() => pick(whole), () => integer(0, 100), () => integer(-20, 20) / 10, () => pick(special)])();
  if (option === 'string') return pick([() => pick(texts), () => pick(texts) + pick(texts)])();
  if (option === 'boolean') return integer(0, 1) === 1;
  if (option === 'readonly number[]') return Array.from({ length: integer(0, 6) }, () => pick(whole));
  if (option === 'Texture') return { format: pick(formats), type: integer(1009, 1016) };
  if (option === 'undefined') return undefined;
  if (option === 'null') return null;
  throw new Error('No inputs for ' + type);
}

let count = 0;
for (const file of files) {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  for (const node of source.statements) {
    if (!ts.isFunctionDeclaration(node)) continue;
    const tags = ts.getJSDocTags(node).map((tag) => ({ name: tag.tagName.text, text: ts.getTextOfJSDocComment(tag.comment) ?? '' }));
    const clauses = (name) => tags.filter((tag) => tag.name === name).map((tag) => tag.text.replace(/^\w+: /, ''));
    if (clauses('ensures').length === 0) continue;
    count++;
    const names = node.parameters.map((parameter) => parameter.name.getText());
    const types = node.parameters.map((parameter) => parameter.type.getText());
    const js = ts.transpile(node.getText().replace(/^export /, ''), { target: ts.ScriptTarget.ESNext });
    const call = new Function(js + `\nreturn ${node.name.text};`)();
    const holds = (list, ...more) => new Function(...names, ...more, `return ${list.map(lazy).join(' && ') || 'true'};`);
    const accepts = holds(clauses('requires')), ensures = holds(clauses('ensures'), 'result');
    const onlyWhole = clauses('numeric').includes('int');
    test(`${node.name.text} in ${file}`, () => {
      let accepted = 0;
      const failure = findCounterexample(
        (integer) => types.map((type) => generate(type, integer, onlyWhole)),
        (values) => { accepted++; return Boolean(ensures(...values, call(...values))); },
        { numRuns: 20000, accepts: (values) => Boolean(accepts(...values)) },
      );
      assert.strictEqual(failure, undefined, JSON.stringify(failure?.input));
      assert(accepted > 100, `only ${accepted} inputs`);
    });
  }
}
test('every contract of a function is covered', () => assert.strictEqual(count, 35));
