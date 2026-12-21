@echo off
rem Gera AppBakeryTray.exe (um arquivo só, não precisa instalar o .NET). Rode no Windows com o SDK do .NET 8 instalado.
cd /d "%~dp0"
dotnet publish Tray\AppBakeryTray.csproj -c Release -r win-x64 --self-contained true ^
  -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -p:EnableCompressionInSingleFile=true -o publicar
if errorlevel 1 (echo FALHOU & exit /b 1)
echo.
echo Pronto: %~dp0publicar\AppBakeryTray.exe
