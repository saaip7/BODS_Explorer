const assert = require('node:assert/strict');
const path = require('node:path');
const vscode = require('vscode');

exports.run = async function () {
  const extension = vscode.extensions.getExtension('bods-tools.bods-explorer');
  assert.ok(extension);
  await extension.activate();
  const document = await vscode.workspace.openTextDocument(path.resolve(__dirname, '../fixtures/reference-only.xml'));
  const editor = await vscode.window.showTextDocument(document);
  const command = 'bodsExplorer.openPreviewToSide';
  const previews = () => vscode.window.tabGroups.all.flatMap(group => group.tabs).filter(tab => tab.label === 'BODS Explorer');
  await vscode.commands.executeCommand(command);
  await vscode.commands.executeCommand(command);
  await new Promise(resolve => setTimeout(resolve, 1500));
  assert.equal(previews().length, 1);
  assert.equal(vscode.window.activeTextEditor, editor);
  assert.notEqual(previews()[0].group.viewColumn, editor.viewColumn);
  const pos = document.positionAt(document.getText().indexOf('<DIExpression'));
  editor.selection = new vscode.Selection(pos, pos);
  await editor.edit(edit => edit.insert(new vscode.Position(0, 0), '<'));
  assert.equal(document.isDirty, true);
  await new Promise(resolve => setTimeout(resolve, 450));
  await vscode.commands.executeCommand('undo');
  await new Promise(resolve => setTimeout(resolve, 450));
  assert.equal(document.isDirty, false);
  await vscode.window.tabGroups.close(previews()[0]);
  assert.equal(previews().length, 0);
};
