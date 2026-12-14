"""Offline packaging fallback for development machines without vsce."""
import json
from pathlib import Path
import sys
from xml.sax.saxutils import escape, quoteattr
from zipfile import ZipFile, ZIP_DEFLATED

root = Path('extension')
info = json.loads((root / 'package.json').read_text(encoding='utf8'))
icon = info['icon']
icon_asset = quoteattr('extension/' + icon)
manifest = f"""<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011">
  <Metadata>
    <Identity Language="en-US" Id="{info['name']}" Version="{info['version']}" Publisher="{info['publisher']}"/>
    <DisplayName>{escape(info['displayName'])}</DisplayName>
    <Description xml:space="preserve">{escape(info['description'])}</Description>
    <Categories>Visualization</Categories>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value="{info['engines']['vscode']}"/>
      <Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="ui"/>
    </Properties>
  </Metadata>
  <Installation><InstallationTarget Id="Microsoft.VisualStudio.Code"/></Installation>
  <Dependencies/>
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true"/>
    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true"/>
    <Asset Type="Microsoft.VisualStudio.Services.Icons.Default" Path={icon_asset} Addressable="true"/>
  </Assets>
</PackageManifest>"""
types = """<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="json" ContentType="application/json"/>
  <Default Extension="vsixmanifest" ContentType="text/xml"/>
  <Default Extension="md" ContentType="text/markdown"/>
  <Default Extension="js" ContentType="application/javascript"/>
  <Default Extension="cjs" ContentType="application/javascript"/>
  <Default Extension="css" ContentType="text/css"/>
  <Default Extension="png" ContentType="image/png"/>
</Types>"""
with ZipFile(sys.argv[1], 'w', compression=ZIP_DEFLATED) as archive:
    archive.writestr('[Content_Types].xml', types)
    archive.writestr('extension.vsixmanifest', manifest)
    for name in ['package.json', 'README.md', 'out/preview.js', 'out/preview.css', 'out/extension.cjs', icon]:
        archive.write(root / name, 'extension/' + name)
