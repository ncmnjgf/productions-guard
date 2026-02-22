import * as vscode from 'vscode';
import traverse, { NodePath } from '@babel/traverse';
import generate from '@babel/generator';
import * as t from '@babel/types';
import * as parser from '@babel/parser';

let statusBarItem: vscode.StatusBarItem;
let decorationType: vscode.TextEditorDecorationType;
let debounceTimer: NodeJS.Timeout | undefined;

const SUPPORTED_LANGUAGES = [
    'javascript',
    'typescript',
    'javascriptreact',
    'typescriptreact'
];

export function activate(context: vscode.ExtensionContext) {

    // 🔥 Better highlight style
    decorationType = vscode.window.createTextEditorDecorationType({
        backgroundColor: 'rgba(255, 0, 0, 0.15)',
        border: '1px solid rgba(255,0,0,0.6)',
        overviewRulerColor: 'red',
        overviewRulerLane: vscode.OverviewRulerLane.Right
    });

    // ✅ Status bar
    statusBarItem = vscode.window.createStatusBarItem(
        vscode.StatusBarAlignment.Right,
        100
    );

    statusBarItem.tooltip = "Production Guard - Remove Console Logs";
    statusBarItem.command = 'productionGuard.showOptions';
    statusBarItem.show();

    context.subscriptions.push(statusBarItem, decorationType);

    // Command to show delete options
    context.subscriptions.push(
        vscode.commands.registerCommand(
            'productionGuard.showOptions',
            showDeleteOptions
        )
    );

    context.subscriptions.push(
        vscode.window.onDidChangeActiveTextEditor(triggerUpdate),
        vscode.workspace.onDidChangeTextDocument(e => {
            if (vscode.window.activeTextEditor?.document === e.document) {
                triggerUpdate();
            }
        })
    );

    triggerUpdate();
}

function triggerUpdate() {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(updateDecorations, 300);
}

function updateDecorations() {

    const editor = vscode.window.activeTextEditor;
    if (!editor) return;

    const document = editor.document;

    if (!SUPPORTED_LANGUAGES.includes(document.languageId)) {
        statusBarItem.hide();
        return;
    }

    statusBarItem.show();

    const text = document.getText();
    if (text.length > 500000) return;

    let ast;
    try {
        ast = parser.parse(text, {
            sourceType: 'module',
            plugins: ['typescript', 'jsx']
        });
    } catch {
        return;
    }

    let count = 0;
    const decorations: vscode.DecorationOptions[] = [];

    traverse(ast, {
        CallExpression(path: NodePath<t.CallExpression>) {
            const callee = path.node.callee;

            if (
                t.isMemberExpression(callee) &&
                t.isIdentifier(callee.object, { name: 'console' })
            ) {
                addDecoration(path);
            }
        },

        DebuggerStatement(path: NodePath<t.DebuggerStatement>) {
            addDecoration(path);
        }
    });

    function addDecoration(path: NodePath<any>) {
        const start = path.node.start;
        const end = path.node.end;

        if (start != null && end != null) {
            decorations.push({
                range: new vscode.Range(
                    document.positionAt(start),
                    document.positionAt(end)
                )
            });
            count++;
        }
    }

    editor.setDecorations(decorationType, decorations);

    statusBarItem.text =
        count > 0 ? `🔥 Logs: ${count}` : `✅ Clean`;
}

async function showDeleteOptions() {

    const option = await vscode.window.showQuickPick([
        "Delete All",
        "Delete Only console.log",
        "Delete Only debugger"
    ]);

    if (!option) return;

    if (option === "Delete All") {
        cleanFile("all");
    }

    if (option === "Delete Only console.log") {
        cleanFile("console");
    }

    if (option === "Delete Only debugger") {
        cleanFile("debugger");
    }
}

async function cleanFile(mode: "all" | "console" | "debugger") {

    const editor = vscode.window.activeTextEditor;
    if (!editor) return;

    const document = editor.document;
    const code = document.getText();

    let ast;
    try {
        ast = parser.parse(code, {
            sourceType: 'module',
            plugins: ['typescript', 'jsx']
        });
    } catch {
        vscode.window.showErrorMessage("Parsing failed.");
        return;
    }

    let removedCount = 0;

    traverse(ast, {

        CallExpression(path: NodePath<t.CallExpression>) {
            if (mode === "debugger") return;

            const callee = path.node.callee;

            if (
                t.isMemberExpression(callee) &&
                t.isIdentifier(callee.object, { name: 'console' })
            ) {
                path.remove();
                removedCount++;
            }
        },

        DebuggerStatement(path: NodePath<t.DebuggerStatement>) {
            if (mode === "console") return;

            path.remove();
            removedCount++;
        }
    });

    if (removedCount === 0) {
        vscode.window.showInformationMessage("Nothing to remove.");
        return;
    }

    const output = generate(ast, { retainLines: true }, code);

    const fullRange = new vscode.Range(
        document.positionAt(0),
        document.positionAt(code.length)
    );

    const edit = new vscode.WorkspaceEdit();
    edit.replace(document.uri, fullRange, output.code);

    await vscode.workspace.applyEdit(edit);

    editor.setDecorations(decorationType, []);
    triggerUpdate();

    vscode.window.showInformationMessage(
        `Removed ${removedCount} item(s)`
    );
}

export function deactivate() {}