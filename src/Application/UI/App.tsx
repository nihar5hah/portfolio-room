import React from 'react';
import ReactDOM from 'react-dom';
import LoadingScreen from './components/LoadingScreen';
import InterfaceUI from './components/InterfaceUI';
import PhoneScreen from './components/PhoneScreen';
import { phone } from './blueprint';
import './style.css';
const createUI = () =>
    ReactDOM.render(
        phone() ? <PhoneScreen /> : <LoadingScreen />,
        document.getElementById('ui'),
    );
const createVolumeUI = () =>
    ReactDOM.render(<InterfaceUI />, document.getElementById('ui-interactive'));
export { createUI, createVolumeUI };
