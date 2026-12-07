"""Sindicatos y cooperativas (Luzana 05/12/2026): 3 dias, Gs. 140.000 total, 8 dias de anticipacion;
excepcion: 5 dias pedidos expresamente = tarifa normal de asamblea (150.000).
Ejecutar:  python3 -m pytest .claude/skills/diario-informaciones/scripts/test_presupuestador_gremial.py"""
import sys
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import presupuestador as p  # noqa: E402

AHORA = datetime(2026, 12, 7, 10, 0)


def aviso(entidad, pedido="", nota=""):
    return f"""{pedido}
CONVOCATORIA A ASAMBLEA GENERAL ORDINARIA
Se convoca a los asociados de {entidad} a la Asamblea General Ordinaria que se realizará el viernes 26 de diciembre de 2026, a las 08:00 horas, en su sede social ubicada en la calle Colon 123, Asunción, para tratar el siguiente:
ORDEN DEL DIA
1. Designación de dos socios para firmar el acta.
2. Lectura de la memoria y balance.
3. Elección de autoridades.
{nota}
LA COMISION DIRECTIVA
"""


def test_detecta_sindicato_y_cooperativa():
    assert p.detectar_entidad("x", p.normalizar("Sindicato de Empleados de X")) == "sindicato"
    assert p.detectar_entidad("x", p.normalizar("S.E.O.D.I.P.S. Sindicato de Empleados")) == "sindicato"
    assert p.detectar_entidad("x", p.normalizar("Cooperativa Medalla Milagrosa Ltda.")) == "cooperativa"


def test_sindicato_3_dias_140000_sin_diferencia():
    r = p.presupuestar(aviso("S.E.O.D.I.P.S. Sindicato de Empleados"), ahora=AHORA)
    assert r.entidad == "sindicato" and r.dias == 3 and r.total == 140000
    assert r.estado == p.DISPONIBLE_VALIDADO and len(r.fechas) == 3
    assert (p.date(2026, 12, 26) - p.date.fromisoformat(r.fechas[-1])).days >= 8


def test_cooperativa_3_dias_140000():
    r = p.presupuestar(aviso("la Cooperativa Medalla Milagrosa Ltda."), ahora=AHORA)
    assert r.dias == 3 and r.total == 140000


def test_cinco_dias_pedidos_expresamente():
    r = p.presupuestar(aviso("la Cooperativa X Ltda.", pedido="Publicar 5 días por favor."), ahora=AHORA)
    assert r.dias == 5 and r.total == 150000


def test_parametro_dias_5():
    r = p.presupuestar(aviso("el Sindicato de X"), dias=5, ahora=AHORA)
    assert r.dias == 5 and r.total == 150000


def test_nota_larga_no_suma_en_3_dias_pero_avisa():
    nota = "NOTA: " + "texto de la nota final de la asamblea " * 12
    r = p.presupuestar(aviso("el Sindicato de X", nota=nota), ahora=AHORA)
    assert r.dias == 3 and r.total == 140000 and r.nota_adicional == 0
    assert r.nota_verificar
