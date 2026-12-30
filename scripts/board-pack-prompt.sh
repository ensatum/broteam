# Общий запрос ключа пакета досок. Вызывающий скрипт задаёт root.
# seal_board_pack required — пустой ключ останавливает сборку.
# seal_board_pack optional — пустой ключ или отсутствие терминала оставляет сборку без пакета.

board_pack_cleanup() {
  rm -f "${root}/build/board-pack.bin"
  unset BOARD_PACK_FILE || true
}

seal_board_pack() {
  local mode="${1:-required}"
  if [[ "${mode}" != "required" && "${mode}" != "optional" ]]; then
    echo "Неизвестный режим ключа пакета досок: ${mode}" >&2
    return 1
  fi
  if [[ ! -t 0 ]]; then
    if [[ "${mode}" == "required" ]]; then
      echo "Ключ пакета досок нужно ввести в терминале." >&2
      return 1
    fi
    echo "Терминала нет, пакет досок в сборку не кладём."
    return 0
  fi
  local pack_key=""
  local prompt="Ключ пакета досок: "
  if [[ "${mode}" == "optional" ]]; then
    prompt="Ключ пакета досок (Enter — без пакета): "
  fi
  read -r -s -p "${prompt}" pack_key
  echo
  if [[ -z "${pack_key}" ]]; then
    if [[ "${mode}" == "required" ]]; then
      echo "Ключ пакета досок пуст." >&2
      return 1
    fi
    echo "Пакет досок пропущен."
    return 0
  fi
  if [[ ! "${pack_key}" =~ ^[A-Za-z0-9_-]{32}$ ]]; then
    unset pack_key
    echo "Ключ пакета досок: 32 символа A-Za-z0-9_-." >&2
    return 1
  fi
  printf '%s' "${pack_key}" | node scripts/seal-board-pack.mjs
  unset pack_key
  export BOARD_PACK_FILE="${root}/build/board-pack.bin"
}
