"""Pruebas de la tarifa de constitución / modificación de estatuto (Eddy 03/12/2026, caso SALAMANDRAS):
Gs. 140.000 hasta 8 líneas y +Gs. 10.000 cada 3 líneas O FRACCIÓN.
Ejecutar:  python3 -m pytest .claude/skills/diario-informaciones/scripts/test_presupuestador_constitucion.py"""
import sys
from datetime import datetime
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))
import presupuestador as p  # noqa: E402

AHORA = datetime(2026, 12, 3, 10, 0)

ESPERADO = {8: 140000, 9: 150000, 11: 150000, 12: 160000, 25: 200000}


def extracto(n_lineas: int) -> str:
    cuerpo = ["Por escritura pública N° 123 del 1 de diciembre de 2026."]
    cuerpo += [f"Línea {i} del extracto de constitución de la sociedad." for i in range(2, n_lineas + 1)]
    return "CONSTITUCIÓN DE SOCIEDAD\nSALAMANDRAS S.A.\n" + "\n".join(cuerpo) + "\n"


@pytest.mark.parametrize("lineas,total", ESPERADO.items())
def test_tramos_de_3_o_fraccion(lineas, total):
    extra, tramos = p.tramos_constitucion(lineas)
    assert extra == max(0, lineas - 8)
    assert 140000 + 10000 * tramos == total


@pytest.mark.parametrize("lineas,total", ESPERADO.items())
def test_presupuesto_constitucion_completo(lineas, total):
    texto = extracto(lineas)
    assert p.contar_lineas(texto) == lineas
    r = p.presupuestar(texto, ahora=AHORA)
    assert r.tipo == "constitucion"
    assert r.total == total


def test_desglose_25_lineas():
    r = p.presupuestar(extracto(25), ahora=AHORA)
    textos = [t for t, _ in r.lineas_desglose]
    assert "Extracto de 25 líneas: 17 líneas adicionales (6 tramos de 3 o fracción)" in textos
    assert r.total == 200000
