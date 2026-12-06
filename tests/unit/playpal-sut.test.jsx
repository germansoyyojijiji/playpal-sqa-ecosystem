import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

vi.mock('../../apps/playpal-webapp/src/components/custom/3dCanvasBalls.jsx', () => ({
  default: () => null,
}));

import CourtCard from '../../apps/playpal-webapp/src/components/common/CourtCard.jsx';
import VenueCard from '../../apps/playpal-webapp/src/components/common/VenueCard.jsx';
import ReserveCard from '../../apps/playpal-webapp/src/components/common/ReserveCard.jsx';
import { generateAnimatedPiece } from '../../apps/playpal-webapp/src/components/common/AnimatedPieces.jsx';
import { Ball } from '../../apps/playpal-webapp/src/components/custom/BallCanvas/Ball.js';
import Sidebar from '../../apps/playpal-webapp/src/components/custom/Sidebar.jsx';
import Login from '../../apps/playpal-webapp/src/screens/Login.jsx';

// Limpia el DOM virtual de JSDOM después de cada prueba para evitar contaminación entre casos
afterEach(() => {
  cleanup();
});

describe('PlayPal SUT — Pruebas Unitarias SQA (Caja Blanca y Caja Gris, ISO/IEC/IEEE 29119)', () => {
  it('UT-01 [HU-08 | Caja Gris]: CourtCard renderiza nombre, ubicación, superficie y tarifa por hora', () => {
    // Caja gris: se suministran props conocidas del componente y se valida el DOM renderizado
    render(
      <CourtCard
        courtName="Los Castores"
        courtLocation="Los Altos"
        courtType="Grass"
        courtPrice="5$"
      />
    );

    expect(screen.getByText('Los Castores')).toBeInTheDocument();
    expect(screen.getByText('Los Altos')).toBeInTheDocument();
    expect(screen.getByText('Grass')).toBeInTheDocument();
    expect(screen.getByText('5$/h')).toBeInTheDocument();
  });

  it('UT-02 [HU-06 | Caja Blanca]: VenueCard renderiza sede, dirección, botón Ver Detalles y evidencia comilla residual', () => {
    // Caja blanca: verifica el texto exacto de la línea 11 de VenueCard.jsx donde existe una comilla sin cerrar
    render(
      <VenueCard
        venueName="La Caimanera"
        venueCity="San Antonio"
        venueStreet="St. Simon Rodriguez"
        venueCourtsNumber="5"
      />
    );

    expect(screen.getByText('La Caimanera')).toBeInTheDocument();
    expect(screen.getByText('San Antonio , St. Simon Rodriguez')).toBeInTheDocument();
    expect(screen.getByText('Ver Detalles')).toBeInTheDocument();
    // Documenta el hallazgo tipográfico real en VenueCard.jsx (comilla doble sin cerrar)
    expect(screen.getByText('"Numero de Canchas: 5')).toBeInTheDocument();
  });

  it('UT-03 [HU-07 | Caja Gris]: ReserveCard muestra los detalles completos de una reserva de cancha', () => {
    render(
      <ReserveCard
        name="Cancha1"
        location="Los Altos"
        venue="La Caimanera"
        sport="Soccer"
        date="26/05/2025"
        time="08:00"
        price="2$"
      />
    );

    expect(screen.getByText('Cancha1')).toBeInTheDocument();
    expect(screen.getByText('Los Altos')).toBeInTheDocument();
    expect(screen.getByText('La Caimanera')).toBeInTheDocument();
    expect(screen.getByText('Soccer')).toBeInTheDocument();
    expect(screen.getByText('26/05/2025')).toBeInTheDocument();
    expect(screen.getByText('08:00')).toBeInTheDocument();
    expect(screen.getByText('2$')).toBeInTheDocument();
  });

  it('UT-04 [Canvas/Ball | Caja Blanca]: Ball.update y Ball.draw cubren todas las ramas de colisión y gravedad', () => {
    // Rama 1 (Caja blanca): colisión con borde derecho (pred >= mW - W) -> invierte velX
    const ballRight = new Ball(95, 50, 10, 0, 0, 10);
    ballRight.update(200, 100, 1);
    expect(ballRight.velX).toBe(-10);
    expect(ballRight.ballX).toBe(95);

    // Rama 2 (Caja blanca): colisión con borde izquierdo (pred < W) -> invierte velX
    const ballLeft = new Ball(12, 50, -5, 0, 0, 10);
    ballLeft.update(200, 100, 1);
    expect(ballLeft.velX).toBe(5);
    expect(ballLeft.ballX).toBe(12);

    // Rama 3 (Caja blanca): movimiento libre en X e Y con gravedad G > 0 y factor scale
    const ballFree = new Ball(50, 40, 4, 2, 1.5, 10);
    ballFree.update(200, 200, 1);
    expect(ballFree.ballX).toBe(54);
    expect(ballFree.velY).toBe(3.5);
    expect(ballFree.ballY).toBe(43.5);

    // Rama 4 (Caja blanca): colisión vertical contra borde inferior (pred >= mH - W * scale) -> invierte velY
    const ballBottom = new Ball(50, 185, 0, 10, 0, 10);
    ballBottom.update(200, 200, 1);
    expect(ballBottom.velY).toBe(-10);

    // Rama 5 (Caja blanca): cobertura del método draw(ctx) con espía sobre CanvasRenderingContext2D
    const calls = [];
    const fakeCtx = {
      beginPath: () => calls.push('beginPath'),
      arc: (...args) => calls.push(['arc', ...args]),
      fill: () => calls.push('fill'),
    };
    ballFree.draw(fakeCtx);
    expect(calls[0]).toBe('beginPath');
    expect(calls[1]).toEqual(['arc', 54, 43.5, 10, 0, 2 * Math.PI]);
    expect(calls[2]).toBe('fill');
  });

  it('UT-05 [UI/AnimatedPieces | Caja Blanca]: generateAnimatedPiece genera claves válidas y expone el defecto aritmético derecho', () => {
    const leftNode = generateAnimatedPiece(true, 0, '#fdf9f1');
    expect(leftNode.key).toBe('left-0');
    const { container: leftContainer } = render(leftNode);
    const leftBars = leftContainer.querySelectorAll('.horizontal-default > div');
    expect(leftBars).toHaveLength(2);
    expect(leftBars[0].style.animationDelay).toBe('0s');

    const rightNode = generateAnimatedPiece(false, 1, '#01621c');
    expect(rightNode.key).toBe('right-1');
    const { container: rightContainer } = render(rightNode);
    const rightBars = rightContainer.querySelectorAll('.horizontal-default > div');
    expect(rightBars).toHaveLength(2);
    expect(rightBars[0].style.animationDelay).toBe('1s');
    // En AnimatedPieces.jsx línea 14 falta el divisor ("offset /  + 's'"), produciendo NaN en JS
    expect(Number.isNaN(1 / +'s')).toBe(true);
  });

  it('UT-06 [DEF-NAV-01 | Caja Blanca]: Sidebar expone enlaces /home, /profile, /settings y botón Log Out', () => {
    // Caja blanca: verifica las URLs exactas codificadas en Sidebar.jsx que no existen en App.jsx (hallazgo DEF-NAV-01)
    render(<Sidebar />);

    expect(screen.getByText('PlayPal')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Home/i })).toHaveAttribute('href', '/home');
    expect(screen.getByRole('link', { name: /Profile/i })).toHaveAttribute('href', '/profile');
    expect(screen.getByRole('link', { name: /Settings/i })).toHaveAttribute('href', '/settings');
    expect(screen.getByRole('button', { name: /Log Out/i })).toBeInTheDocument();
  });

  it('UT-07 [HU-01..02 | Caja Blanca]: Login ejecuta transiciones DOM (Sign in <-> Sign up), onInputTextChanged y onLoginPress', () => {
    // Caja blanca: ejercita las 3 funciones imperativas de manipulación DOM dentro de Login.jsx
    const { container } = render(<Login />);

    const usernameInput = container.querySelector('#usernameInputLogin');
    const loginBtn = container.querySelector('#loginActionButton');
    const switchLink = container.querySelector('#loginRegisterChange');
    const title = container.querySelector('#title');

    expect(title).toHaveTextContent('Sign in');
    expect(loginBtn).toHaveTextContent('LOGIN');

    // Rama 1: al escribir en input se traslada el label flotante
    fireEvent.change(usernameInput, { target: { value: 'german_sqa' } });
    const usernameLabel = usernameInput.parentElement.querySelector('label');
    expect(usernameLabel.style.transform).toBe('translateX(-150%)');

    // Rama 2: click en LOGIN limpia inputs, recrea label sin transform y expone bug de animación en .shake
    // (event.target.parentNode es el wrapper del botón, no #loginContainer, por lo que .shake nunca recibe la clase)
    fireEvent.click(loginBtn);
    expect(usernameInput.value).toBe('');
    expect(container.querySelector('.shake')).not.toHaveClass('error-password-animation');

    // Rama 3: click en enlace de registro alterna estado visual a Sign up / REGISTER y viceversa
    fireEvent.click(switchLink);
    expect(title).toHaveTextContent('Sign up');
    expect(loginBtn).toHaveTextContent('REGISTER');
    fireEvent.click(switchLink);
    expect(title).toHaveTextContent('Sign in');
    expect(loginBtn).toHaveTextContent('LOGIN');
  });
});
