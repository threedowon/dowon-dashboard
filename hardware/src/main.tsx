import React from 'react';
import {createRoot} from 'react-dom/client';
import Sheet from './Sheet';
import Purchasing from './Purchasing';
import './sheet.css';

createRoot(document.getElementById('root')!).render(new URLSearchParams(location.search).get('view')==='purchases'?<div className="purchase-standalone"><h1>Hardware Sheet · 프로젝트 통합 구매</h1><p className="purchase-page-intro">프로젝트를 선택하고, 부족한 부품을 한 번에 구매합니다.</p><Purchasing/></div>:<Sheet/>);
