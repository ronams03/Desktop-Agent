; AgentDesk portable launcher.
;
; Replaces electron-builder's portable target, which re-extracts the whole app
; into a deterministic shared temp directory on every launch. A second launch
; (double-click, or a click while the first is still extracting) would wipe
; that directory while the running app was using it.
;
; This launcher extracts the app ONCE per build into a private per-user folder
; (%LOCALAPPDATA%\AgentDesk\<BUILD_ID>) using a staging directory + atomic
; rename, then starts AgentDesk.exe from there. Concurrent first launches are
; serialized with a named mutex, and later launches skip extraction entirely.
;
; Compile-time defines (passed by scripts/build-portable.js):
;   APP_DIR     absolute path to dist\win-unpacked
;   BUILD_ID    unique id for this build (used as the install sub-folder name)
;   OUT_FILE    absolute path for the output exe
;   BUILD_ICON  absolute path to icon.ico

Unicode true
!include "LogicLib.nsh"
!include "FileFunc.nsh"

!ifndef APP_DIR
  !error "APP_DIR must be defined"
!endif
!ifndef BUILD_ID
  !error "BUILD_ID must be defined"
!endif
!ifndef OUT_FILE
  !error "OUT_FILE must be defined"
!endif
!ifndef BUILD_ICON
  !error "BUILD_ICON must be defined"
!endif

Name "AgentDesk"
Caption "AgentDesk"
OutFile "${OUT_FILE}"
Icon "${BUILD_ICON}"
RequestExecutionLevel user
AutoCloseWindow true
CRCCheck off
WindowIcon Off
XPStyle on
ShowInstDetails nevershow
SilentInstall silent

; The payload is stored uncompressed: fast builds/extractions on slow disks
; and no dependency on 7-Zip helper plugins.
SetCompress off
SetDatablockOptimize off

VIProductVersion "1.0.0.0"
VIAddVersionKey /LANG=1033 "ProductName" "AgentDesk"
VIAddVersionKey /LANG=1033 "FileDescription" "AgentDesk - AI Desktop Agent"
VIAddVersionKey /LANG=1033 "FileVersion" "1.0.0.0"
VIAddVersionKey /LANG=1033 "ProductVersion" "1.0.0.0"
VIAddVersionKey /LANG=1033 "LegalCopyright" "Copyright (c) 2026 AgentDesk"

Var /GLOBAL MutexHandle
Var /GLOBAL InstallRoot
Var /GLOBAL TargetDir
Var /GLOBAL StagingDir
Var /GLOBAL AppExe
Var /GLOBAL LaunchParams

Section "AgentDesk"
  ; --- 1. Serialize first-run extraction across concurrent launches ----------
  StrCpy $MutexHandle 0
  System::Call 'kernel32::CreateMutex(p 0, i 0, t "AgentDeskExtract-${BUILD_ID}") p .r9'
  StrCpy $MutexHandle $R9
  ${If} $MutexHandle != 0
    System::Call 'kernel32::WaitForSingleObject(p r9, i -1) i .r8'
  ${EndIf}

  ; --- 2. Per-user locations --------------------------------------------------
  StrCpy $InstallRoot "$LOCALAPPDATA\AgentDesk"
  StrCpy $TargetDir "$InstallRoot\${BUILD_ID}"
  StrCpy $StagingDir "$InstallRoot\${BUILD_ID}.tmp"
  StrCpy $AppExe "$TargetDir\AgentDesk.exe"

  ; Already extracted by an earlier launch of this build?
  ${If} ${FileExists} "$TargetDir\.complete"
  ${AndIf} ${FileExists} "$AppExe"
  ${AndIf} ${FileExists} "$TargetDir\resources\app-server\server.js"
    Goto release
  ${EndIf}

  ; --- 3. Extract into a private staging folder, then publish atomically -----
  RMDir /r "$TargetDir"
  RMDir /r "$StagingDir"
  CreateDirectory "$InstallRoot"
  CreateDirectory "$StagingDir"

  ClearErrors
  SetOverwrite on
  SetOutPath "$StagingDir"
  File /r "${APP_DIR}\*.*"
  SetOutPath "$InstallRoot"

  ; Completion marker is written inside the staging folder before the rename,
  ; so the final folder only ever exists when the extraction finished.
  StrCpy $0 ""
  ClearErrors
  FileOpen $0 "$StagingDir\.complete" w
  ${If} $0 == ""
    Goto extractFail
  ${EndIf}
  FileWrite $0 "${BUILD_ID}"
  FileClose $0
  StrCpy $0 ""

  ClearErrors
  Rename "$StagingDir" "$TargetDir"
  ${If} ${Errors}
    ; Another launch may have published the same build first; that is fine.
    ${If} ${FileExists} "$TargetDir\.complete"
      RMDir /r "$StagingDir"
    ${Else}
      Goto extractFail
    ${EndIf}
  ${EndIf}

  release:
  ; --- 4. Release the extraction lock before starting the app ----------------
  ${If} $MutexHandle != 0
    System::Call 'kernel32::ReleaseMutex(p r9)'
    System::Call 'kernel32::CloseHandle(p r9)'
    StrCpy $MutexHandle 0
  ${EndIf}

  ; --- 5. Start AgentDesk (same env vars as electron-builder's portable) -----
  System::Call 'Kernel32::SetEnvironmentVariable(t, t)i ("PORTABLE_EXECUTABLE_DIR", "$EXEDIR").r0'
  System::Call 'Kernel32::SetEnvironmentVariable(t, t)i ("PORTABLE_EXECUTABLE_FILE", "$EXEPATH").r0'
  System::Call 'Kernel32::SetEnvironmentVariable(t, t)i ("PORTABLE_EXECUTABLE_APP_FILENAME", "AgentDesk.exe").r0'
  ${GetParameters} $LaunchParams
  SetOutPath "$EXEDIR"
  ExecWait '"$AppExe" $LaunchParams' $0
  SetErrorLevel $0
  Goto done

  extractFail:
  ${If} $MutexHandle != 0
    System::Call 'kernel32::ReleaseMutex(p r9)'
    System::Call 'kernel32::CloseHandle(p r9)'
    StrCpy $MutexHandle 0
  ${EndIf}
  MessageBox MB_ICONSTOP "AgentDesk could not be unpacked to:$\r$\n$TargetDir$\r$\n$\r$\nCheck that the disk has free space and try again." /SD IDOK
  SetErrorLevel 1
  Abort

  done:
SectionEnd
