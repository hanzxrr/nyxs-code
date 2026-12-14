; Hooks Tauri's NSIS installer runs (bundle.windows.nsis.installerHooks in tauri.conf.json).

; The updater starts this installer and only then ends Nyxs, so the installer can get here while
; Nyxs is still closing. Tauri's check for a running app comes right after this hook and gives up
; at once when Windows won't let it close that process ("Insufficient permissions to close
; Nyxs"); the user had to cancel and update again. Waits until no process uses the executable and
; it can be written, up to 10 s: past that, Tauri's check decides as before.
!macro NYXS_WAIT_FOR_EXIT exe
  Push $0
  Push $1
  Push $2
  Push $3
  Push $4
  Push $5
  ${If} ${FileExists} "${exe}"
    ${For} $4 1 50
      StrCpy $5 0
      ClearErrors
      FileOpen $0 "${exe}" a
      ${IfNot} ${Errors}
        FileClose $0
        !insertmacro RestartManager_StartSession $1
        ${If} $1 != ""
          !insertmacro RestartManager_RegisterFile $1 "${exe}"
          ${If} $0 = 0
            System::Call 'RSTRTMGR::RmGetList(i r1, *i .r2, *i 0, p 0, *i .r3) i .r0'
            ; 234 is ERROR_MORE_DATA: some process still uses it.
            ${If} $0 = 234
              StrCpy $5 1
            ${EndIf}
          ${EndIf}
          !insertmacro RestartManager_EndSession $1
        ${EndIf}
      ${Else}
        StrCpy $5 1
      ${EndIf}
      ${If} $5 = 0
        ${ExitFor}
      ${EndIf}
      Sleep 200
    ${Next}
    ClearErrors
  ${EndIf}
  Pop $5
  Pop $4
  Pop $3
  Pop $2
  Pop $1
  Pop $0
!macroend

; The installer finds the previous install's folder under Software\<publisher>\Nyxs. Up to 0.8.56
; the publisher was "destinopositivo": an update that finds nothing under the new name would put
; a second copy in the default folder when the user had picked another one. This runs after the
; folder is chosen and before any file is copied, so pointing $INSTDIR back keeps the update in
; place. Only in update mode: a manual install keeps the folder the user picked on the page.
!macro NSIS_HOOK_PREINSTALL
  ${If} $UpdateMode = 1
    Push $0
    ReadRegStr $0 SHCTX "Software\Nyxs Code\Nyxs" ""
    ${If} $0 == ""
      ReadRegStr $0 SHCTX "Software\destinopositivo\Nyxs" ""
      ${If} $0 != ""
      ${AndIf} ${FileExists} "$0\*.*"
        StrCpy $INSTDIR $0
        SetOutPath $INSTDIR
      ${EndIf}
    ${EndIf}
    Pop $0
    !insertmacro NYXS_WAIT_FOR_EXIT "$INSTDIR\${MAINBINARYNAME}.exe"
  ${EndIf}
!macroend
