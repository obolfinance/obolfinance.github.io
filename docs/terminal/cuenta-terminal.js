// Botón de la cuenta en el encabezado de la terminal web: "Ingresar" sin sesión,
// o el chanchito y el nombre del usuario (lleva al perfil) con sesión.
(function () {
  'use strict';
  var C = window.ObolCuenta;
  var caja = document.getElementById('cuenta-term');
  if (!C || !caja) return;

  var cargadoPara = null;

  function sinSesion() {
    cargadoPara = null;
    caja.textContent = '';
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'ct-ingresar';
    b.textContent = 'Ingresar';
    b.addEventListener('click', function () { C.abrirIngreso('ingresar'); });
    caja.appendChild(b);
  }

  function conSesion(sesion) {
    if (cargadoPara === sesion.user.id) return;
    cargadoPara = sesion.user.id;
    var meta = sesion.user.user_metadata || {};
    var a = document.createElement('a');
    a.className = 'ct-perfil';
    a.href = '../perfil.html';
    a.title = 'Mi perfil';
    var img = document.createElement('img');
    img.alt = '';
    img.width = 28; img.height = 28;
    img.src = '../assets/skins/none_x_x_none.jpg';
    var nombre = document.createElement('span');
    nombre.textContent = meta.full_name || (sesion.user.email || '').split('@')[0] || 'Mi perfil';
    a.appendChild(img);
    a.appendChild(nombre);
    caja.textContent = '';
    caja.appendChild(a);

    // '*' (perfil propio): incluye la skin de edición limitada si la columna existe.
    C.cliente.from('profiles').select('*').eq('id', sesion.user.id).maybeSingle()
      .then(function (r) {
        if (r.error || !r.data) return;
        if (r.data.display_name) nombre.textContent = r.data.display_name;
        if (window.ObolSkins) img.src = '../assets/skins/' + window.ObolSkins.archivo(r.data) + '.jpg';
      });
  }

  function alCambiar(s) { if (s) conSesion(s); else sinSesion(); }
  C.cuandoEste(alCambiar);
  C.alCambiar(alCambiar);
})();
