; Desinstalar o Houdini tira o "Abrir com o Windows" das Tarefas (T7, Decisão 140): o valor "Houdini" que o app
; grava em HKCU\...\Run com --na-bandeja. Numa atualização o desinstalador da versão antiga também roda; aí o valor
; fica, senão a atualização desligaria o login item até a próxima abertura do app.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Houdini"
  ${endIf}
!macroend
