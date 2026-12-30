# Общий запрос подтверждения сборки. Вызывающий скрипт задаёт root.
# seal_board_pack required — без нужного ввода сборка останавливается.
# seal_board_pack optional — слово confirm или отсутствие терминала оставляет сборку без пакета.

board_pack_cleanup() {
  rm -f "${root}/build/board-pack.bin"
  unset BOARD_PACK_FILE || true
}

seal_board_pack() {
  local mode="${1:-required}"
  if [[ "${mode}" != "required" && "${mode}" != "optional" ]]; then
    echo "Неизвестный режим подтверждения: ${mode}" >&2
    return 1
  fi
  if [[ ! -t 0 ]]; then
    if [[ "${mode}" == "required" ]]; then
      echo "Нужно подтверждение." >&2
      return 1
    fi
    return 0
  fi
  local answer=""
  read -r -s -p "Введите confirm: " answer
  echo
  if [[ -z "${answer}" || "${answer}" == "confirm" ]]; then
    unset answer
    if [[ "${mode}" == "required" ]]; then
      echo "Нужно подтверждение." >&2
      return 1
    fi
    return 0
  fi
  if [[ ! "${answer}" =~ ^[A-Za-z0-9_-]{32}$ ]]; then
    unset answer
    echo "Нужно подтверждение." >&2
    return 1
  fi
  printf '%s' "${answer}" | node scripts/seal-board-pack.mjs
  unset answer
  export BOARD_PACK_FILE="${root}/build/board-pack.bin"
}
