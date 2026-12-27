/**
 * Finds every user-facing English message in the source code, for the i18n
 * completeness test: exception messages, validation messages set in DTOs,
 * `{ message: '...' }` success responses and in-app notification texts.
 * Template literals become patterns: `Order ${id} not found` -> `Order {0} not found`.
 */
import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import * as ts from 'typescript';

export interface ExtractedMessage {
  text: string;
  file: string;
  line: number;
  kind: 'exception' | 'validation' | 'response' | 'notification';
}

const NOTIFY_METHODS = new Set(['notify', 'notifyMany', 'notifyAdmins']);

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.ts$/.test(name) && !/\.spec\.ts$/.test(name) ? [path] : [];
  });
}

/** Literal text of a string/template node, or null when it isn't a literal. */
export function literalText(node: ts.Node): string | null {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return node.text;
  }
  if (ts.isTemplateExpression(node)) {
    let text = node.head.text;
    node.templateSpans.forEach((span, i) => {
      text += `{${i}}${span.literal.text}`;
    });
    return text;
  }
  if (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.PlusToken
  ) {
    const left = literalText(node.left);
    const right = literalText(node.right);
    if (left !== null && right !== null) return left + right;
  }
  if (ts.isParenthesizedExpression(node)) return literalText(node.expression);
  return null;
}

export function extractMessages(root: string): ExtractedMessage[] {
  const out: ExtractedMessage[] = [];
  for (const file of files(root)) {
    if (file.includes('/database/') || file.includes('/scripts/')) continue;
    const source = ts.createSourceFile(
      file,
      readFileSync(file, 'utf8'),
      ts.ScriptTarget.Latest,
      true,
    );
    const add = (node: ts.Node, kind: ExtractedMessage['kind']): void => {
      if (ts.isConditionalExpression(node)) {
        add(node.whenTrue, kind);
        add(node.whenFalse, kind);
        return;
      }
      if (
        ts.isBinaryExpression(node) &&
        node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken
      ) {
        add(node.right, kind);
        return;
      }
      const text = literalText(node);
      if (text === null || !/[a-z]/i.test(text)) return;
      out.push({
        text,
        file,
        line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1,
        kind,
      });
    };
    const visit = (node: ts.Node) => {
      // new XxxException('...')
      if (
        ts.isNewExpression(node) &&
        ts.isIdentifier(node.expression) &&
        /Exception$/.test(node.expression.text) &&
        node.arguments?.length
      ) {
        add(node.arguments[0], 'exception');
      }
      // { message: '...' } in DTO decorators and in responses; { reason: `...` }
      // of events shown to people; { error: '...' } of error bodies
      if (ts.isPropertyAssignment(node) && ts.isIdentifier(node.name)) {
        const name = node.name.text;
        if (name === 'message') {
          const inDecorator = !!ts.findAncestor(node, ts.isDecorator);
          add(node.initializer, inDecorator ? 'validation' : 'response');
        } else if (name === 'reason' || name === 'error') {
          add(node.initializer, 'response');
        }
      }
      // problems.push('...'), assertOwnerOrAdmin(user, ownerId, '...')
      if (ts.isCallExpression(node)) {
        const callee = node.expression;
        const name = ts.isIdentifier(callee)
          ? callee.text
          : ts.isPropertyAccessExpression(callee)
            ? callee.name.text
            : '';
        const target = ts.isPropertyAccessExpression(callee)
          ? callee.expression.getText(source)
          : '';
        if (name === 'push' && /problems|missing/.test(target)) {
          node.arguments.forEach((arg) => add(arg, 'response'));
        }
        if (name === 'assertOwnerOrAdmin' && node.arguments[2]) {
          add(node.arguments[2], 'exception');
        }
      }
      // notifications.notify(userId, 'Title', 'Message')
      if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        NOTIFY_METHODS.has(node.expression.name.text)
      ) {
        const args = node.arguments;
        const start = node.expression.name.text === 'notifyAdmins' ? 0 : 1;
        if (args[start]) add(args[start], 'notification');
        if (args[start + 1]) add(args[start + 1], 'notification');
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return out;
}
