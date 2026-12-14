#!/usr/bin/env python3
"""Abre o ACP oficial do agy para o Colônia Zero.

Quando o agyacc está instalado, usa a conta selecionada nele (ou a de COLONIA_AGY_CONTA),
com o mesmo isolamento do wrapper. Sem agyacc, cai no `agy acp` comum.
"""
import os
import runpy
import shutil
import sys
from pathlib import Path


def die_with_parent() -> None:
    """No Linux, este processo (e o agy que ele vira via exec) morre junto com o app que o abriu."""
    try:
        import ctypes
        import signal

        libc = ctypes.CDLL(None, use_errno=True)
        PR_SET_PDEATHSIG = 1
        libc.prctl(PR_SET_PDEATHSIG, signal.SIGTERM)
        if os.getppid() == 1:
            sys.exit(0)
    except Exception:
        pass


def main() -> None:
    die_with_parent()
    extra = sys.argv[1:]
    agyacc = Path.home() / ".local/libexec/agyacc/agyacc.py"
    if agyacc.exists():
        acc = runpy.run_path(str(agyacc))
        alias = os.environ.get("COLONIA_AGY_CONTA") or acc["current"]()
        acc["require_identity"](alias)
        argv, env = acc["native_argv"](alias, ["acp", *extra])
        os.execve(argv[0], argv, env)

    agy = shutil.which("agy")
    if not agy:
        sys.exit("agy não encontrado no PATH")
    os.execv(agy, [agy, "acp", *extra])


main()
